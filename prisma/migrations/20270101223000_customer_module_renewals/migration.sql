-- Additive customer intent journal. No entitlement, payment or grants changed.
CREATE TABLE public.module_renewal_requests (
  id UUID NOT NULL PRIMARY KEY,
  "companyId" TEXT NOT NULL,
  "requestedBy" TEXT NOT NULL,
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 12),
  "moduleIds" TEXT[] NOT NULL CHECK (cardinality("moduleIds") BETWEEN 1 AND 100),
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) = cardinality("moduleIds")),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'rejected', 'cancelled')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "module_renewal_requests_companyId_createdAt_idx" ON public.module_renewal_requests("companyId", "createdAt");
CREATE VIEW public.vendor_inspection_module_renewals WITH (security_barrier = true) AS
 SELECT id,"companyId",months,"moduleIds",items,status,"createdAt"
 FROM public.module_renewal_requests;
REVOKE ALL ON public.vendor_inspection_module_renewals FROM PUBLIC;
