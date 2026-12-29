-- =============================================================================
-- Migration: 20261228000000_m4_6_business_segmentation_metadata.sql
-- Authentic MVP Milestone 4, Ticket 6: Business Segmentation Columns
-- =============================================================================
-- 1. Adds dedicated segmentation columns to `public.businesses`:
--      - `business_types text[] NOT NULL DEFAULT '{}'::text[]`
--      - `city text`
--      - `staff_size text`
-- 2. Updates `public.onboard_owner_business` to accept `p_business_types`,
--    `p_city`, and `p_staff_size` and persist them atomically on creation.
-- =============================================================================

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS business_types text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS staff_size text;

DROP FUNCTION IF EXISTS public.onboard_owner_business(text, text, text, text, text);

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

  -- Serialize concurrent onboarding calls for the same user within this tx.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  -- Idempotency: return existing active owner business if already onboarded.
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

  -- Derive display_name from argument or JWT claims/email.
  v_display_name := COALESCE(
    NULLIF(btrim(COALESCE(p_display_name, '')), ''),
    NULLIF(btrim(COALESCE(v_jwt -> 'user_metadata' ->> 'full_name', '')), ''),
    NULLIF(btrim(COALESCE(v_jwt -> 'user_metadata' ->> 'name', '')), ''),
    NULLIF(btrim(COALESCE(v_jwt ->> 'email', '')), ''),
    'Owner'
  );

  -- Use supplied code or generate a clean uppercase slug + short suffix.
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
    created_by
  )
  VALUES (
    v_member_id,
    v_business_id,
    v_uid,
    v_display_name,
    'owner',
    'active',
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
    is_active,
    assigned_by_member_id
  )
  VALUES (
    v_business_id,
    v_branch_id,
    v_member_id,
    true,
    v_member_id
  );

  SELECT * INTO v_business FROM public.businesses WHERE id = v_business_id;
  SELECT * INTO v_branch FROM public.branches WHERE id = v_branch_id;

  RETURN jsonb_build_object(
    'business', to_jsonb(v_business),
    'branch', to_jsonb(v_branch),
    'member_id', v_member_id,
    'already_existed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.onboard_owner_business(text, text, text, text, text, text[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.onboard_owner_business(text, text, text, text, text, text[], text, text) TO authenticated;
