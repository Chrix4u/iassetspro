-- Location movements use the durable stock movement row as their command.
-- Existing movements are not replayed or assigned inferred location balances.
BEGIN;
ALTER TABLE "stock_movements" ADD COLUMN "allocationBefore" DOUBLE PRECISION, ADD COLUMN "allocationAfter" DOUBLE PRECISION;
ALTER TABLE "inventory_adjustments" ADD COLUMN "allocationMode" TEXT NOT NULL DEFAULT 'aggregate', ADD COLUMN "countLocationName" TEXT;
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inventory_adjustment_allocation_mode" CHECK ("allocationMode" IN ('aggregate','location'));
ALTER TABLE "stock_movements" ADD CONSTRAINT "inventory_movement_location_counts" CHECK (("allocationBefore" IS NULL AND "allocationAfter" IS NULL) OR ("allocationBefore" IS NOT NULL AND "allocationAfter" IS NOT NULL AND "allocationLocationId" IS NOT NULL AND "allocationPlantId" IS NOT NULL AND "allocationUnit" IS NOT NULL AND "allocationBefore">=0 AND "allocationBefore"<'Infinity'::float8 AND "allocationAfter">=0 AND "allocationAfter"<'Infinity'::float8));
CREATE OR REPLACE FUNCTION inventory_sync_single_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bucket_count bigint;
  matching_count bigint;
  primary_count bigint;
  total_qty double precision;
  primary_qty double precision;
  next_qty double precision;
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO "inventory_stock_allocations" ("itemId","plantId","locationId","availableQty","unitOfMeasure","isActive","updatedAt")
    VALUES (NEW.id,NEW."plantId",NEW."locationId",NEW."currentStock",NEW."unitOfMeasure",NEW."isActive",NEW."updatedAt");
    RETURN NEW;
  END IF;
  IF OLD.id IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'Inventory identity cannot be changed' USING ERRCODE='23514'; END IF;
  SELECT count(*),count(*) FILTER (WHERE ROW(a."plantId",a."locationId",a."availableQty",a."unitOfMeasure",a."isActive") IS NOT DISTINCT FROM ROW(OLD."plantId",OLD."locationId",OLD."currentStock",OLD."unitOfMeasure",OLD."isActive")),
    count(*) FILTER (WHERE a."locationId" IS NOT DISTINCT FROM OLD."locationId"),
    sum(a."availableQty"),max(a."availableQty") FILTER (WHERE a."locationId" IS NOT DISTINCT FROM OLD."locationId")
  INTO bucket_count,matching_count,primary_count,total_qty,primary_qty
  FROM "inventory_stock_allocations" a WHERE a."itemId"=OLD.id;
  IF ROW(OLD."plantId",OLD."locationId",OLD."currentStock",OLD."unitOfMeasure",OLD."isActive") IS DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."currentStock",NEW."unitOfMeasure",NEW."isActive")
     AND EXISTS (SELECT 1 FROM "inventory_transfers" t WHERE t."itemId"=OLD.id AND t.status='in_transit' AND t."allocationMode"='allocated') THEN
    RAISE EXCEPTION 'Complete or cancel the approved allocation transfer before changing this stock' USING ERRCODE='23514';
  END IF;
  -- A nested location-movement trigger has already changed the explicit bucket.
  -- Accept only a fully reconciled NEW aggregate with unchanged custody identity.
  IF pg_trigger_depth()>1 AND OLD."currentStock" IS DISTINCT FROM NEW."currentStock"
     AND ROW(OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."isActive") IS NOT DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."isActive")
     AND primary_count=1 AND abs(total_qty-NEW."currentStock")<=1e-9
     AND NOT EXISTS (SELECT 1 FROM "inventory_stock_allocations" a WHERE a."itemId"=NEW.id AND (a."plantId"<>NEW."plantId" OR a."unitOfMeasure"<>NEW."unitOfMeasure" OR a."isActive"<>NEW."isActive" OR a."locationId" IS NULL OR NOT(a."availableQty">=0 AND a."availableQty"<'Infinity'::float8))) THEN
    RETURN NEW;
  END IF;
  IF bucket_count=1 AND matching_count=1 THEN
    IF ROW(OLD."plantId",OLD."locationId",OLD."currentStock",OLD."unitOfMeasure",OLD."isActive") IS DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."currentStock",NEW."unitOfMeasure",NEW."isActive") THEN
      UPDATE "inventory_stock_allocations" SET "plantId"=NEW."plantId","locationId"=NEW."locationId","availableQty"=NEW."currentStock","unitOfMeasure"=NEW."unitOfMeasure","isActive"=NEW."isActive","updatedAt"=NEW."updatedAt" WHERE "itemId"=OLD.id;
    END IF;
    RETURN NEW;
  END IF;
  IF bucket_count<2 OR primary_count<>1 OR OLD."locationId" IS NULL OR NOT (OLD."currentStock">=0 AND OLD."currentStock"<'Infinity'::float8)
     OR NOT (abs(total_qty-OLD."currentStock")<=1e-9)
     OR EXISTS (SELECT 1 FROM "inventory_stock_allocations" a WHERE a."itemId"=OLD.id AND (a."locationId" IS NULL OR a."plantId"<>OLD."plantId" OR a."unitOfMeasure"<>OLD."unitOfMeasure" OR a."isActive"<>OLD."isActive" OR NOT(a."availableQty">=0 AND a."availableQty"<'Infinity'::float8))) THEN
    RAISE EXCEPTION 'Allocation balances require reconciliation' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."isActive") IS DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."isActive") THEN
    RAISE EXCEPTION 'Consolidate stock into its primary location before changing item location, unit or active status' USING ERRCODE='23514';
  END IF;
  IF OLD."currentStock" IS DISTINCT FROM NEW."currentStock" THEN
    next_qty := primary_qty+(NEW."currentStock"-OLD."currentStock");
    IF NOT(NEW."currentStock">=0 AND NEW."currentStock"<'Infinity'::float8 AND next_qty>=0 AND next_qty<'Infinity'::float8)
       OR NOT(abs((total_qty-primary_qty+next_qty)-NEW."currentStock")<=1e-9) THEN
      RAISE EXCEPTION 'Insufficient primary-location available stock or unsupported precision; transfer stock to primary first' USING ERRCODE='23514';
    END IF;
    UPDATE "inventory_stock_allocations" SET "availableQty"=next_qty,"updatedAt"=NEW."updatedAt" WHERE "itemId"=OLD.id AND "locationId"=OLD."locationId";
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","quantityAfter","unitBefore","unitAfter","activeBefore","activeAfter")
    VALUES (NEW.id,NEW."itemCode",NEW."plantId",NEW."locationId",'primary_available_changed',primary_qty,next_qty,NEW."unitOfMeasure",NEW."unitOfMeasure",NEW."isActive",NEW."isActive");
  END IF;
  RETURN NEW;
END;
$$;


CREATE FUNCTION inventory_apply_location_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item_row "inventory_items"%ROWTYPE;
  existing_qty double precision;
  total_qty double precision;
  primary_count bigint;
  delta_qty double precision;
BEGIN
  IF NEW."allocationBefore" IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO item_row FROM "inventory_items" WHERE id=NEW."itemId" FOR UPDATE;
  IF NOT FOUND OR NOT item_row."isActive" OR item_row."locationId" IS NULL OR NEW."allocationPlantId"<>item_row."plantId" OR NEW."allocationUnit"<>item_row."unitOfMeasure" THEN RAISE EXCEPTION 'Location movement custody identity changed' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "inventory_locations" l WHERE l.id=NEW."allocationLocationId" AND l."plantId"=item_row."plantId" AND l."isActive") THEN RAISE EXCEPTION 'Movement location must be active and owned by the item plant' USING ERRCODE='23514'; END IF;
  IF EXISTS (SELECT 1 FROM "inventory_transfers" t WHERE t."itemId"=item_row.id AND t.status='in_transit' AND t."allocationMode"='allocated') THEN RAISE EXCEPTION 'Complete or cancel the approved transfer first' USING ERRCODE='23514'; END IF;
  SELECT sum(a."availableQty"),count(*) FILTER (WHERE a."locationId"=item_row."locationId"),coalesce(max(a."availableQty") FILTER (WHERE a."locationId"=NEW."allocationLocationId"),0)
    INTO total_qty,primary_count,existing_qty FROM "inventory_stock_allocations" a WHERE a."itemId"=item_row.id;
  IF primary_count<>1 OR NOT(abs(total_qty-item_row."currentStock")<=1e-9) OR existing_qty<>NEW."allocationBefore" OR item_row."currentStock"<>NEW."previousStock" OR EXISTS (
    SELECT 1 FROM "inventory_stock_allocations" a LEFT JOIN "inventory_locations" l ON l.id=a."locationId" WHERE a."itemId"=item_row.id AND (a."locationId" IS NULL OR a."plantId"<>item_row."plantId" OR a."unitOfMeasure"<>item_row."unitOfMeasure" OR NOT a."isActive" OR l."plantId" IS DISTINCT FROM item_row."plantId" OR l."isActive" IS DISTINCT FROM true OR NOT(a."availableQty">=0 AND a."availableQty"<'Infinity'::float8))
  ) THEN RAISE EXCEPTION 'Location movement balance or revision requires reconciliation' USING ERRCODE='23514'; END IF;
  delta_qty:=NEW."allocationAfter"-NEW."allocationBefore";
  IF NEW.type NOT IN ('in','out','adjustment') OR NOT(NEW.quantity>0 AND NEW.quantity<'Infinity'::float8 AND NEW."newStock">=0 AND NEW."newStock"<'Infinity'::float8) OR delta_qty=0 OR (NEW.type='in' AND delta_qty<0) OR (NEW.type='out' AND delta_qty>0) OR abs(abs(delta_qty)-NEW.quantity)>1e-9 OR abs((NEW."previousStock"+delta_qty)-NEW."newStock")>1e-9 OR NEW."newStock"=NEW."previousStock" THEN
    RAISE EXCEPTION 'Invalid location movement quantities' USING ERRCODE='23514';
  END IF;
  INSERT INTO "inventory_stock_allocations" ("itemId","plantId","locationId","availableQty","unitOfMeasure","isActive")
    VALUES(item_row.id,item_row."plantId",NEW."allocationLocationId",NEW."allocationAfter",item_row."unitOfMeasure",true)
    ON CONFLICT ("itemId","locationId") DO UPDATE SET "availableQty"=EXCLUDED."availableQty","updatedAt"=CURRENT_TIMESTAMP;
  -- Preserve a zero bucket for a held requisition that may be released here.
  UPDATE "inventory_items" SET "currentStock"=NEW."newStock","updatedAt"=CURRENT_TIMESTAMP WHERE id=item_row.id;
  INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","quantityAfter","unitBefore","unitAfter","activeBefore","activeAfter")
    VALUES(item_row.id,item_row."itemCode",item_row."plantId",NEW."allocationLocationId",'location_'||NEW.type,NEW."allocationBefore",NEW."allocationAfter",item_row."unitOfMeasure",item_row."unitOfMeasure",true,true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_location_movement_apply AFTER INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION inventory_apply_location_movement();
COMMIT;
