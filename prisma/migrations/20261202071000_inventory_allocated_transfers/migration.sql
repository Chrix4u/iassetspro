-- Explicit opt-in transfer mode. Existing records retain legacy whole relocation.
BEGIN;
LOCK TABLE "inventory_items", "inventory_transfers" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "inventory_transfers" ADD COLUMN "allocationMode" TEXT NOT NULL DEFAULT 'whole';
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfer_allocation_mode" CHECK ("allocationMode" IN ('whole','allocated'));

-- Existing integrations continue to use the designated primary location.
-- The aggregate is never debited from secondary stock implicitly.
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
  END IF;
  RETURN NEW;
END;
$$;

-- Allocation transfer completion alone may move quantities between buckets.
-- The item aggregate is unchanged; audit and two bucket journal events commit together.
CREATE FUNCTION inventory_complete_allocation_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item_row "inventory_items"%ROWTYPE;
  source_qty double precision;
  dest_qty double precision;
  source_next double precision;
  dest_next double precision;
  total_qty double precision;
  primary_count bigint;
BEGIN
  IF NEW."allocationMode"<>'allocated' OR OLD.status=NEW.status OR NEW.status<>'completed' THEN RETURN NEW; END IF;
  IF OLD.status<>'in_transit' OR NEW."itemId"<>OLD."itemId" OR NEW."fromLocationId" IS DISTINCT FROM OLD."fromLocationId" OR NEW."toLocationId" IS DISTINCT FROM OLD."toLocationId" OR NEW.quantity<>OLD.quantity OR NEW."fromLocationId" IS NULL OR NEW."toLocationId" IS NULL OR NEW."fromLocationId"=NEW."toLocationId" OR NOT(NEW.quantity>0 AND NEW.quantity<'Infinity'::float8) THEN
    RAISE EXCEPTION 'Invalid allocation transfer completion' USING ERRCODE='23514';
  END IF;
  SELECT * INTO item_row FROM "inventory_items" WHERE id=NEW."itemId" FOR UPDATE;
  IF NOT FOUND OR NOT item_row."isActive" OR item_row."locationId" IS NULL THEN RAISE EXCEPTION 'Active item with registered primary location required' USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM "inventory_locations" l WHERE l.id IN (NEW."fromLocationId",NEW."toLocationId",item_row."locationId") AND l."plantId"=item_row."plantId" AND l."isActive") <> (SELECT count(DISTINCT x) FROM unnest(ARRAY[NEW."fromLocationId",NEW."toLocationId",item_row."locationId"]) x) THEN
    RAISE EXCEPTION 'Both transfer locations and primary must belong to the same active plant location set' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM "inventory_request_items" r WHERE r."itemId"=item_row.id AND r."quantityReserved">0) OR EXISTS (SELECT 1 FROM "repair_material_requests" r WHERE r."itemId"=item_row.id AND r."stockReserved" AND r.status IN ('storekeeper_approved','store_approved','picking')) THEN
    RAISE EXCEPTION 'Resolve outstanding material reservations before transfer' USING ERRCODE='23514';
  END IF;
  SELECT sum(a."availableQty"),count(*) FILTER (WHERE a."locationId"=item_row."locationId"),
    max(a."availableQty") FILTER (WHERE a."locationId"=NEW."fromLocationId"),coalesce(max(a."availableQty") FILTER (WHERE a."locationId"=NEW."toLocationId"),0)
  INTO total_qty,primary_count,source_qty,dest_qty FROM "inventory_stock_allocations" a WHERE a."itemId"=item_row.id;
  IF primary_count<>1 OR source_qty IS NULL OR NOT(abs(total_qty-item_row."currentStock")<=1e-9) OR NEW.quantity>source_qty OR EXISTS (
    SELECT 1 FROM "inventory_stock_allocations" a LEFT JOIN "inventory_locations" l ON l.id=a."locationId"
    WHERE a."itemId"=item_row.id AND (a."plantId"<>item_row."plantId" OR a."unitOfMeasure"<>item_row."unitOfMeasure" OR NOT a."isActive" OR a."locationId" IS NULL OR l."plantId" IS DISTINCT FROM item_row."plantId" OR l."isActive" IS DISTINCT FROM true OR NOT(a."availableQty">=0 AND a."availableQty"<'Infinity'::float8))
  ) THEN RAISE EXCEPTION 'Source allocation or aggregate requires reconciliation' USING ERRCODE='23514'; END IF;
  source_next:=source_qty-NEW.quantity; dest_next:=dest_qty+NEW.quantity;
  IF NOT(source_next>=0 AND source_next<source_qty AND dest_next>dest_qty AND dest_next<'Infinity'::float8 AND abs((source_next+dest_next)-(source_qty+dest_qty))<=1e-9) THEN
    RAISE EXCEPTION 'Transfer quantity precision is unsupported' USING ERRCODE='23514';
  END IF;
  UPDATE "inventory_stock_allocations" SET "availableQty"=source_next,"updatedAt"=CURRENT_TIMESTAMP WHERE "itemId"=item_row.id AND "locationId"=NEW."fromLocationId";
  INSERT INTO "inventory_stock_allocations" ("itemId","plantId","locationId","availableQty","unitOfMeasure","isActive") VALUES (item_row.id,item_row."plantId",NEW."toLocationId",dest_next,item_row."unitOfMeasure",true)
    ON CONFLICT ("itemId","locationId") DO UPDATE SET "availableQty"=EXCLUDED."availableQty","updatedAt"=CURRENT_TIMESTAMP;
  DELETE FROM "inventory_stock_allocations" WHERE "itemId"=item_row.id AND "locationId"=NEW."fromLocationId" AND "locationId"<>item_row."locationId" AND "availableQty"=0;
  INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","quantityAfter","unitBefore","unitAfter","activeBefore","activeAfter")
  VALUES (item_row.id,item_row."itemCode",item_row."plantId",NEW."fromLocationId",'allocation_transfer_out',source_qty,source_next,item_row."unitOfMeasure",item_row."unitOfMeasure",true,true),
    (item_row.id,item_row."itemCode",item_row."plantId",NEW."toLocationId",'allocation_transfer_in',dest_qty,dest_next,item_row."unitOfMeasure",item_row."unitOfMeasure",true,true);
  UPDATE "inventory_items" SET "updatedAt"=CURRENT_TIMESTAMP WHERE id=item_row.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_allocation_transfer_completion AFTER UPDATE ON "inventory_transfers" FOR EACH ROW EXECUTE FUNCTION inventory_complete_allocation_transfer();
CREATE OR REPLACE FUNCTION inventory_capture_book_balance() RETURNS trigger LANGUAGE plpgsql AS $$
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
    VALUES (NEW.id,NEW."itemCode",NEW."plantId",NEW."locationId",CASE WHEN (SELECT count(*) FROM "inventory_stock_allocations" WHERE "itemId"=OLD.id)>1 THEN 'item_total_updated' ELSE 'updated' END,OLD."currentStock",NEW."currentStock",OLD."unitOfMeasure",NEW."unitOfMeasure",OLD."isActive",NEW."isActive");
  END IF;
  RETURN NEW;
END;
$$;
COMMIT;
