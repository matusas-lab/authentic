-- =============================================================================
-- Migration: 20261230000000_m5_1_staff_schema_and_uniqueness.sql
-- Authentic Milestone 5, Ticket 1: Staff Schema, Global Uniqueness & Immutability
-- =============================================================================
-- 1. Adds per-staff visibility, SMS-source, and password-rotation columns to
--    `public.business_members`:
--      - `transaction_visibility_window` (default `'1_day'`)
--      - `is_sms_source` (default `false`)
--      - `must_change_password` (default `true`)
-- 2. Backfills existing `owner` rows to `must_change_password = false` and
--    updates `public.onboard_owner_business` so new owners start with
--    `must_change_password = false`.
-- 3. Replaces per-business `normalized_username` uniqueness with global
--    case-insensitive uniqueness across all Businesses.
-- 4. Enforces immutability of `username` and `normalized_username` after creation.
-- 5. Exposes a `service_role`-only `public.is_staff_email_taken(text)` helper
--    checking both `public.business_members.normalized_username` and
--    `auth.users.email` for global uniqueness before Staff creation completes.
-- =============================================================================

ALTER TABLE public.business_members
  ADD COLUMN IF NOT EXISTS transaction_visibility_window text NOT NULL DEFAULT '1_day',
  ADD COLUMN IF NOT EXISTS is_sms_source boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.business_members'::regclass
      AND conname = 'business_members_transaction_visibility_window_check'
  ) THEN
    ALTER TABLE public.business_members
      ADD CONSTRAINT business_members_transaction_visibility_window_check
      CHECK (
        transaction_visibility_window = ANY (
          ARRAY[
            '1_day'::text,
            '1_week'::text,
            '1_month'::text,
            '3_months'::text,
            '6_months'::text,
            '1_year'::text,
            'lifetime'::text
          ]
        )
      );
  END IF;
END
$$;

-- Existing Google-authenticated Owners do not go through temporary password rotation.
UPDATE public.business_members
SET must_change_password = false
WHERE role = 'owner'
  AND must_change_password = true;

-- Global uniqueness of Odoo-style Staff Email across all Businesses.
DROP INDEX IF EXISTS public.idx_business_members_normalized_username;

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_members_global_normalized_username
  ON public.business_members (lower(btrim(normalized_username)))
  WHERE normalized_username IS NOT NULL;

-- Immutability of username and normalized_username after creation.
CREATE OR REPLACE FUNCTION private.protect_business_member_username_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF (
    (OLD.username IS NOT NULL AND NEW.username IS DISTINCT FROM OLD.username)
    OR (
      OLD.normalized_username IS NOT NULL
      AND NEW.normalized_username IS DISTINCT FROM OLD.normalized_username
    )
  ) THEN
    RAISE EXCEPTION 'Staff username and normalized_username are immutable after creation'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_business_member_username_immutability ON public.business_members;

CREATE TRIGGER trg_protect_business_member_username_immutability
  BEFORE UPDATE ON public.business_members
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_business_member_username_immutability();

-- Service-role-only helper to verify global Staff Email uniqueness across both
-- public.business_members.normalized_username and auth.users.email.
CREATE OR REPLACE FUNCTION public.is_staff_email_taken(p_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_normalized text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF v_normalized = '' THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.business_members bm
    WHERE lower(btrim(bm.normalized_username)) = v_normalized
  ) OR EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE lower(btrim(u.email)) = v_normalized
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_staff_email_taken(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff_email_taken(text) TO service_role;

-- Keep onboard_owner_business inserting Owners with must_change_password = false.
CREATE OR REPLACE FUNCTION public.onboard_owner_business(
  p_business_name text,
  p_display_name text DEFAULT NULL,
  p_business_code text DEFAULT NULL,
  p_currency_code text DEFAULT 'ETB',
  p_timezone text DEFAULT 'Africa/Addis_Ababa',
  p_business_types text[] DEFAULT '{}'::text[],
  p_city text DEFAULT NULL,
  p_staff_size text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_jwt jsonb := (SELECT auth.jwt());
  v_business public.businesses;
  v_business_id uuid;
  v_branch public.branches;
  v_branch_id uuid;
  v_member_id uuid;
  v_clean_name text;
  v_clean_code text;
  v_display_name text;
  v_currency_code text;
  v_timezone text;
  v_business_types text[];
  v_clean_city text;
  v_clean_staff_size text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  SELECT bm.id, bm.business_id
    INTO v_member_id, v_business_id
  FROM public.business_members bm
  WHERE bm.user_id = v_uid
    AND bm.role = 'owner'
    AND bm.status = 'active'
  ORDER BY bm.created_at ASC
  LIMIT 1;

  IF v_business_id IS NOT NULL THEN
    SELECT b.*
      INTO v_business
    FROM public.businesses b
    WHERE b.id = v_business_id;

    SELECT br.*
      INTO v_branch
    FROM public.branches br
    WHERE br.business_id = v_business.id
      AND br.is_active = true
    ORDER BY br.is_main DESC, br.created_at ASC
    LIMIT 1;

    RETURN jsonb_build_object(
      'business', to_jsonb(v_business),
      'branch', CASE WHEN v_branch.id IS NULL THEN NULL ELSE to_jsonb(v_branch) END,
      'member_id', v_member_id,
      'already_existed', true
    );
  END IF;

  v_clean_name := NULLIF(btrim(COALESCE(p_business_name, '')), '');
  IF v_clean_name IS NULL THEN
    RAISE EXCEPTION 'Business name is required' USING ERRCODE = '22023';
  END IF;

  v_currency_code := COALESCE(NULLIF(btrim(COALESCE(p_currency_code, '')), ''), 'ETB');
  v_timezone := COALESCE(NULLIF(btrim(COALESCE(p_timezone, '')), ''), 'Africa/Addis_Ababa');
  v_business_types := COALESCE(p_business_types, '{}'::text[]);
  v_clean_city := NULLIF(btrim(COALESCE(p_city, '')), '');
  v_clean_staff_size := NULLIF(btrim(COALESCE(p_staff_size, '')), '');

  v_display_name := COALESCE(
    NULLIF(btrim(COALESCE(p_display_name, '')), ''),
    NULLIF(btrim(COALESCE(v_jwt -> 'user_metadata' ->> 'full_name', '')), ''),
    NULLIF(btrim(COALESCE(v_jwt -> 'user_metadata' ->> 'name', '')), ''),
    NULLIF(btrim(COALESCE(v_jwt ->> 'email', '')), ''),
    'Owner'
  );

  v_clean_code := NULLIF(btrim(COALESCE(p_business_code, '')), '');
  IF v_clean_code IS NULL THEN
    v_clean_code := upper(
      regexp_replace(
        left(v_clean_name, 16),
        '[^a-zA-Z0-9]+',
        '_',
        'g'
      )
    );
    v_clean_code := trim(both '_' FROM v_clean_code);
    IF v_clean_code = '' THEN
      v_clean_code := 'BIZ';
    END IF;
    v_clean_code := v_clean_code || '_' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  END IF;

  v_business_id := gen_random_uuid();
  v_branch_id := gen_random_uuid();
  v_member_id := gen_random_uuid();

  INSERT INTO public.businesses (
    id,
    name,
    code,
    business_type,
    business_types,
    city,
    staff_size,
    currency_code,
    timezone,
    status,
    tracking_started_at,
    created_by
  )
  VALUES (
    v_business_id,
    v_clean_name,
    v_clean_code,
    v_business_types[1],
    v_business_types,
    v_clean_city,
    v_clean_staff_size,
    v_currency_code,
    v_timezone,
    'active',
    now(),
    v_uid
  );

  INSERT INTO public.business_members (
    id,
    business_id,
    user_id,
    display_name,
    role,
    status,
    must_change_password,
    created_by
  )
  VALUES (
    v_member_id,
    v_business_id,
    v_uid,
    v_display_name,
    'owner',
    'active',
    false,
    v_uid
  );

  INSERT INTO public.branches (
    id,
    business_id,
    name,
    code,
    is_main,
    is_active
  )
  VALUES (
    v_branch_id,
    v_business_id,
    'Main Branch',
    'MAIN',
    true,
    true
  );

  INSERT INTO public.branch_memberships (
    business_id,
    branch_id,
    member_id,
    assigned_by_member_id,
    is_active
  )
  VALUES (
    v_business_id,
    v_branch_id,
    v_member_id,
    v_member_id,
    true
  );

  SELECT b.* INTO v_business FROM public.businesses b WHERE b.id = v_business_id;
  SELECT br.* INTO v_branch FROM public.branches br WHERE br.id = v_branch_id;

  RETURN jsonb_build_object(
    'business', to_jsonb(v_business),
    'branch', to_jsonb(v_branch),
    'member_id', v_member_id,
    'already_existed', false
  );
END;
$$;
