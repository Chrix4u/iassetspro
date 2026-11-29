-- Aggregate-only consistency review; no record identifiers or credentials.
-- Execute using an authorized read-only database connection.
-- Nonzero counts require investigation, not automatic repair.
SELECT 'component_twin_asset_mismatch' AS check_name, count(*)::bigint AS flagged
FROM component_registry c JOIN digital_twins t ON t.id=c."twinId"
WHERE c."assetId" IS DISTINCT FROM t."assetId"
UNION ALL
SELECT 'component_parent_asset_mismatch', count(*) FROM component_registry c
JOIN component_registry p ON p.id=c."parentId" WHERE c."assetId" IS DISTINCT FROM p."assetId"
UNION ALL
SELECT 'component_meter_asset_mismatch', count(*) FROM asset_meters m
JOIN component_registry c ON c.id=m."componentId" WHERE m."assetId" IS DISTINCT FROM c."assetId"
UNION ALL
SELECT 'meter_reading_metadata_mismatch', count(*) FROM meter_readings r
JOIN asset_meters m ON m.id=r."assetMeterId"
WHERE r."assetId" IS DISTINCT FROM m."assetId" OR r."meterName" IS DISTINCT FROM m.name OR r.unit IS DISTINCT FROM m.unit
UNION ALL
SELECT 'pm_explicit_meter_mismatch', count(*) FROM pm_schedule_tasks p
JOIN asset_meters m ON m.id=p."assetMeterId"
WHERE p."assetId" IS DISTINCT FROM m."assetId" OR p."meterName" IS DISTINCT FROM m.name OR p."frequencyUnit" IS DISTINCT FROM m.unit
UNION ALL
SELECT 'material_work_order_plant_mismatch', count(*) FROM repair_material_requests r
JOIN work_orders w ON w.id=r."workOrderId"
WHERE r."plantId" IS NOT NULL AND r."plantId" IS DISTINCT FROM w."plantId"
UNION ALL
SELECT 'material_inventory_plant_mismatch', count(*) FROM repair_material_requests r
JOIN inventory_items i ON i.id=r."itemId" JOIN work_orders w ON w.id=r."workOrderId"
WHERE i."plantId" IS DISTINCT FROM w."plantId"
UNION ALL
SELECT 'material_quantity_out_of_balance', count(*) FROM repair_material_requests r
WHERE r."quantityIssued" < 0 OR r."quantityReturned" < 0 OR coalesce(r."consumedQty",0)<0
OR coalesce(r."wastedQty",0)<0 OR coalesce(r."consumedQty",0)+coalesce(r."wastedQty",0)+r."quantityReturned">r."quantityIssued"+0.001
OR (r.status='closed' AND (r."quantityIssued"<=0 OR abs(coalesce(r."consumedQty",0)+coalesce(r."wastedQty",0)+r."quantityReturned"-r."quantityIssued")>0.001))
UNION ALL
SELECT 'negative_inventory_balance', count(*) FROM inventory_items WHERE "currentStock"<-0.001
UNION ALL
SELECT 'tool_transfer_plant_mismatch', count(*) FROM tool_transfer_requests x
JOIN tools t ON t.id=x."toolId" WHERE x."plantId" IS NOT NULL AND x."plantId" IS DISTINCT FROM t."plantId"
UNION ALL
SELECT 'spare_return_work_order_plant_mismatch', count(*) FROM spare_part_returns r
JOIN work_orders w ON w.id=r."workOrderId" WHERE r."plantId" IS NOT NULL AND r."plantId" IS DISTINCT FROM w."plantId"
UNION ALL
SELECT 'spare_return_inventory_plant_mismatch', count(*) FROM spare_part_returns r
JOIN inventory_items i ON i.id=r."itemId" JOIN work_orders w ON w.id=r."workOrderId" WHERE i."plantId" IS DISTINCT FROM w."plantId"
UNION ALL
SELECT 'unapproved_production_meter_posting', count(*) FROM production_shift_records r
WHERE r.status<>'approved' AND (r."meterReadingId" IS NOT NULL OR r."runtimeMeterReadingId" IS NOT NULL)
ORDER BY check_name;
