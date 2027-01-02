-- Additive reservation. No existing request or entitlement is changed.
ALTER TABLE public.module_renewal_requests
  ADD COLUMN "checkoutReference" TEXT,
  ADD COLUMN "checkoutQuoteDigest" TEXT,
  ADD COLUMN "checkoutReservedAt" TIMESTAMP(3),
  DROP CONSTRAINT module_renewal_requests_status_check,
  ADD CONSTRAINT module_renewal_requests_status_check
    CHECK (status IN ('pending', 'checkout_pending', 'completed', 'rejected', 'cancelled')),
  ADD CONSTRAINT module_renewal_requests_checkout_reservation_check CHECK (
    (status <> 'checkout_pending' AND "checkoutReference" IS NULL AND "checkoutQuoteDigest" IS NULL AND "checkoutReservedAt" IS NULL)
    OR
    (status IN ('checkout_pending', 'completed') AND "checkoutReference" IS NOT NULL AND "checkoutQuoteDigest" IS NOT NULL AND "checkoutReservedAt" IS NOT NULL
     AND "checkoutReference" = 'renewal-' || id::text AND "checkoutQuoteDigest" ~ '^[a-f0-9]{64}$' AND "checkoutReservedAt" >= "createdAt")
  );
CREATE UNIQUE INDEX "module_renewal_requests_checkoutReference_key" ON public.module_renewal_requests("checkoutReference");
