-- =============================================================================
-- Migration: 20261231000000_m5_3_device_upserts_and_revocation_guard.sql
-- Authentic Milestone 5, Ticket 3 (Hardening):
-- 1. Adds unique partial indexes on `public.devices(business_id, device_key)`
--    and `public.device_assignments(business_id, device_id, member_id)` for
--    active assignments.
-- 2. Updates `public.register_cashier_device(...)` to use atomic
--    `INSERT ... ON CONFLICT` upserts and refuse re-activating revoked devices
--    (`revoked_at IS NOT NULL` -> `42501`).
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_business_device_key
  ON public.devices (business_id, device_key)
  WHERE device_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_assignments_active_unique
  ON public.device_assignments (business_id, device_id, member_id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION public.register_cashier_device(
  p_business_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_device_key text DEFAULT NULL,
  p_device_name text DEFAULT 'Authentic Device',
  p_platform text DEFAULT 'android',
  p_os_version text DEFAULT NULL,
  p_api_level integer DEFAULT NULL,
  p_app_version text DEFAULT NULL,
  p_device_manufacturer text DEFAULT NULL,
  p_device_model text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_member_id uuid;
  v_is_sms_source boolean;
  v_device_type text;
  v_clean_key text;
  v_clean_name text;
  v_clean_platform text;
  v_device_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT bm.id, bm.is_sms_source
    INTO v_member_id, v_is_sms_source
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_uid
    AND bm.status = 'active'
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Active business membership required' USING ERRCODE = '42501';
  END IF;

  v_clean_key := NULLIF(btrim(COALESCE(p_device_key, '')), '');
  IF v_clean_key IS NULL THEN
    RAISE EXCEPTION 'device_key is required' USING ERRCODE = '22023';
  END IF;

  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.branches br
    WHERE br.id = p_branch_id
      AND br.business_id = p_business_id
  ) THEN
    RAISE EXCEPTION 'Branch does not belong to business' USING ERRCODE = '22023';
  END IF;

  v_device_type := CASE
    WHEN COALESCE(v_is_sms_source, false) THEN 'sms_source'
    ELSE 'cashier_terminal'
  END;

  v_clean_name := COALESCE(NULLIF(btrim(COALESCE(p_device_name, '')), ''), 'Authentic Device');
  v_clean_platform := COALESCE(NULLIF(btrim(COALESCE(p_platform, '')), ''), 'android');

  INSERT INTO public.devices (
    business_id,
    branch_id,
    device_key,
    device_name,
    device_type,
    platform,
    os_version,
    api_level,
    app_version,
    device_manufacturer,
    device_model,
    is_active,
    last_seen_at,
    registered_by_member_id,
    revoked_at
  )
  VALUES (
    p_business_id,
    p_branch_id,
    v_clean_key,
    v_clean_name,
    v_device_type,
    v_clean_platform,
    p_os_version,
    p_api_level,
    p_app_version,
    p_device_manufacturer,
    p_device_model,
    true,
    now(),
    v_member_id,
    NULL
  )
  ON CONFLICT (business_id, device_key) WHERE device_key IS NOT NULL
  DO UPDATE SET
    branch_id = EXCLUDED.branch_id,
    device_name = EXCLUDED.device_name,
    device_type = EXCLUDED.device_type,
    platform = EXCLUDED.platform,
    os_version = EXCLUDED.os_version,
    api_level = EXCLUDED.api_level,
    app_version = EXCLUDED.app_version,
    device_manufacturer = EXCLUDED.device_manufacturer,
    device_model = EXCLUDED.device_model,
    is_active = true,
    last_seen_at = now()
  WHERE public.devices.revoked_at IS NULL
  RETURNING id INTO v_device_id;

  IF v_device_id IS NULL THEN
    RAISE EXCEPTION 'Device has been revoked' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_assignments (
    business_id,
    device_id,
    member_id,
    assigned_by_member_id,
    assigned_at,
    is_active
  )
  VALUES (
    p_business_id,
    v_device_id,
    v_member_id,
    v_member_id,
    now(),
    true
  )
  ON CONFLICT (business_id, device_id, member_id) WHERE is_active = true
  DO NOTHING;

  RETURN jsonb_build_object(
    'device_id', v_device_id,
    'device_type', v_device_type
  );
END;
$$;
