BEGIN;
CREATE TABLE "inventory_allocation_retirements" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "itemId" TEXT NOT NULL,
 "itemCode" TEXT NOT NULL,
 "locationId" TEXT NOT NULL,
 "plantId" TEXT NOT NULL,
 "unit" TEXT NOT NULL,
 "allocationId" INTEGER NOT NULL,
 "actorId" TEXT NOT NULL,
 "reason" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "inventory_allocation_retirements_itemId_createdAt_idx" ON "inventory_allocation_retirements" ("itemId","createdAt");
CREATE INDEX "inventory_allocation_retirements_locationId_createdAt_idx" ON "inventory_allocation_retirements" ("locationId","createdAt");
CREATE FUNCTION inventory_retire_empty_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 i "inventory_items"%ROWTYPE;
 a "inventory_stock_allocations"%ROWTYPE;
BEGIN
 SELECT * INTO i FROM "inventory_items" WHERE id=NEW."itemId" FOR UPDATE;
 IF NOT FOUND OR i."plantId"<>NEW."plantId" OR i."itemCode"<>NEW."itemCode" OR i."unitOfMeasure"<>NEW.unit OR i."locationId" IS NULL OR i."locationId"=NEW."locationId" THEN
  RAISE EXCEPTION 'Only a reconciled secondary allocation may be retired' USING ERRCODE='23514';
 END IF;
 SELECT * INTO a FROM "inventory_stock_allocations" WHERE id=NEW."allocationId" AND "itemId"=i.id AND "locationId"=NEW."locationId" FOR UPDATE;
 IF NOT FOUND OR a."availableQty"<>0 OR a."plantId"<>i."plantId" OR a."unitOfMeasure"<>i."unitOfMeasure" OR a."isActive"<>i."isActive" THEN
  RAISE EXCEPTION 'Secondary allocation changed or is not empty' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM "inventory_locations" l WHERE l.id=NEW."locationId" AND l."plantId"=i."plantId")
 OR (SELECT count(*) FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id AND x."locationId"=i."locationId")<>1
 OR NOT(i."currentStock">=0 AND i."currentStock"<'Infinity'::float8)
 OR NOT(abs((SELECT sum(x."availableQty") FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id)-i."currentStock")<=1e-9)
 OR EXISTS(SELECT 1 FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id AND (x."plantId"<>i."plantId" OR x."unitOfMeasure"<>i."unitOfMeasure" OR x."isActive"<>i."isActive" OR x."locationId" IS NULL OR NOT(x."availableQty">=0 AND x."availableQty"<'Infinity'::float8))) THEN
  RAISE EXCEPTION 'Allocation balance or identity requires reconciliation' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM "inventory_request_items" r WHERE r."itemId"=i.id AND r."quantityReserved">0)
 OR EXISTS(SELECT 1 FROM "repair_material_requests" r WHERE r."itemId"=i.id AND (r."stockReserved" OR r."quantityIssued">0) AND r.status NOT IN ('closed','rejected','cancelled'))
 OR EXISTS(SELECT 1 FROM "spare_part_returns" r WHERE r."itemId"=i.id AND r.status NOT IN ('returned_to_store','disposed','rejected'))
 OR EXISTS(SELECT 1 FROM "receiving_records" r WHERE r."itemId"=i.id AND r."custodyStatus" IN ('quarantined','in_repair'))
 OR EXISTS(SELECT 1 FROM "inventory_transfers" t WHERE t."itemId"=i.id AND t.status IN ('pending','in_transit'))
 OR EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('pending','approved') AND (t."sourceItemId"=i.id OR t."destinationItemId"=i.id))
 OR EXISTS(SELECT 1 FROM "inventory_adjustments" r WHERE r."itemId"=i.id AND r.status='pending') THEN
  RAISE EXCEPTION 'Resolve open item custody, transfers and counts before retiring empty allocations' USING ERRCODE='23514';
 END IF;
 IF length(trim(NEW.reason))<5 THEN RAISE EXCEPTION 'Retirement reason required' USING ERRCODE='23514'; END IF;
 DELETE FROM "inventory_stock_allocations" WHERE id=a.id;
 INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","unitBefore","activeBefore") VALUES(i.id,i."itemCode",i."plantId",a."locationId",'empty_allocation_retired',0,i."unitOfMeasure",i."isActive");
 UPDATE "inventory_items" SET "updatedAt"=CURRENT_TIMESTAMP WHERE id=i.id;
 RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_empty_allocation_retirement AFTER INSERT ON "inventory_allocation_retirements" FOR EACH ROW EXECUTE FUNCTION inventory_retire_empty_allocation();
CREATE FUNCTION inventory_guard_retirement_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Allocation retirement history is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER inventory_retirement_history_guard BEFORE UPDATE OR DELETE ON "inventory_allocation_retirements" FOR EACH ROW EXECUTE FUNCTION inventory_guard_retirement_history();

-- Deactivation must not strand an intended receipt/return or an empty destination
-- that is part of an open inter-plant transfer.
CREATE FUNCTION inventory_guard_location_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."isActive" AND NOT NEW."isActive" AND (
 EXISTS(SELECT 1 FROM "inventory_stock_allocations" a WHERE a."locationId"=OLD.id)
 OR EXISTS(SELECT 1 FROM "inventory_transfers" t WHERE t.status IN ('pending','in_transit') AND (t."fromLocationId"=OLD.id OR t."toLocationId"=OLD.id))
 OR EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('pending','approved') AND (t."sourceLocationId"=OLD.id OR t."destinationLocationId"=OLD.id))
 OR EXISTS(SELECT 1 FROM "receiving_records" r WHERE r."stockLocationId"=OLD.id AND r."custodyStatus" IN ('quarantined','in_repair'))
 OR EXISTS(SELECT 1 FROM "spare_part_returns" r WHERE r."stockLocationId"=OLD.id AND r.status NOT IN ('returned_to_store','disposed','rejected'))
 OR EXISTS(SELECT 1 FROM "repair_material_requests" r WHERE r."stockLocationId"=OLD.id AND (r."stockReserved" OR r."quantityIssued">0) AND r.status NOT IN ('closed','rejected','cancelled'))
 OR EXISTS(SELECT 1 FROM "inventory_request_items" r WHERE r."reservationLocationId"=OLD.id AND r."quantityReserved">0)
 ) THEN RAISE EXCEPTION 'Location has open inventory assignments or custody' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_location_deactivation_guard BEFORE UPDATE ON "inventory_locations" FOR EACH ROW EXECUTE FUNCTION inventory_guard_location_deactivation();
COMMIT;
