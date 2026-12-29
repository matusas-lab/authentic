-- M4T9-1: Business suspension schema and anti-self-reactivation trigger
-- Adds suspension_reason + suspended_at columns to public.businesses,
-- constrains suspension_reason to valid values, and prevents authenticated/anon
-- callers from modifying status, suspension_reason, or suspended_at.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS suspension_reason text NULL,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.businesses'::regclass
      AND conname = 'businesses_suspension_reason_check'
  ) THEN
    ALTER TABLE public.businesses
      ADD CONSTRAINT businesses_suspension_reason_check
      CHECK (
        suspension_reason IS NULL
        OR suspension_reason = ANY (
          ARRAY[
            'subscription_expired'::text,
            'payment_failed'::text,
            'admin_suspended'::text
          ]
        )
      );
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION private.protect_business_suspension_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
    OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
  ) AND current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'Only administrators or billing services may modify business suspension fields'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_business_suspension_columns ON public.businesses;

CREATE TRIGGER trg_protect_business_suspension_columns
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_business_suspension_columns();
