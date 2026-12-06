-- Narrow inspection projections; no production role or grant is provisioned by this migration.
CREATE VIEW public.vendor_inspection_company WITH (security_barrier = true) AS
 SELECT id, "companyName" FROM public.company_profile;
CREATE VIEW public.vendor_inspection_modules WITH (security_barrier = true) AS
 SELECT s.code, s."isCore", s."isSystemLicensed", s."validFrom", s."validUntil",
        (c.id IS NOT NULL) AS "hasCompanyModule", c."companyId", c."isActive", c."isEnabled", c."licensedAt"
 FROM public.system_modules s LEFT JOIN public.company_modules c ON c."systemModuleId"=s.id;
CREATE VIEW public.vendor_inspection_completions WITH (security_barrier = true) AS
 SELECT "entityId", "userId", "newValues", "createdAt" FROM public.audit_logs
 WHERE "entityType"='vendor_license_request_completion';
REVOKE ALL ON public.vendor_inspection_company,public.vendor_inspection_modules,public.vendor_inspection_completions FROM PUBLIC;
