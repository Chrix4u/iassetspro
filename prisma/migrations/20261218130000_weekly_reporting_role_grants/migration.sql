-- Add only weekly reporting grants to existing deployments. Preserve custom
-- roles, user assignments, permission overrides, licenses and other grants.
INSERT INTO "permissions" ("id", "slug", "name", "module", "action", "description", "createdAt", "updatedAt")
SELECT 'weekly-perm-' || md5('production_records.' || action),
       'production_records.' || action, 'Production Records - ' || initcap(action),
       'production_records', action, initcap(action) || ' access for Production Records module',
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM unnest(ARRAY['view','create','update','approve','export','reconcile']) AS action
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "roles" ("id", "slug", "name", "description", "level", "isSystem", "createdAt", "updatedAt")
VALUES ('weekly-role-' || md5('production_planner'), 'production_planner', 'Production Planner',
        'Records and submits weekly machine operating information for each reporting week; reconciliation participant',
        60, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

WITH grants(role_slug, permission_slug) AS (
  SELECT role_slug, 'production_records.' || action
  FROM unnest(ARRAY['production_manager','production_planner']) AS role_slug
  CROSS JOIN unnest(ARRAY['view','create','update','export']) AS action
  UNION ALL
  SELECT 'plant_manager', 'production_records.' || action
  FROM unnest(ARRAY['view','approve','reconcile','export']) AS action
  UNION ALL
  SELECT 'admin', 'production_records.' || action
  FROM unnest(ARRAY['view','create','update','approve','export','reconcile']) AS action
  UNION ALL
  SELECT 'production_planner', permission_slug
  FROM unnest(ARRAY['dashboard.view','assets.view','assets.view_own','production.view','production_surveys.view','maintenance_requests.view','reports.view','notifications.view']) AS permission_slug
)
INSERT INTO "role_permissions" ("id", "roleId", "permissionId", "createdAt")
SELECT 'weekly-grant-' || md5(r.id || ':' || p.id), r.id, p.id, CURRENT_TIMESTAMP
FROM grants g JOIN "roles" r ON r.slug = g.role_slug
JOIN "permissions" p ON p.slug = g.permission_slug
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
