-- =============================================================================
-- Migration: 20261230010000_m5_3_cashier_device_and_password_rpcs.sql
-- Authentic Milestone 5, Ticket 3: Cashier Device Registration & Password Rotation RPCs
-- =============================================================================
-- 1. `public.register_cashier_device(...)`: SECURITY DEFINER RPC that registers
--    or updates a Cashier's physical device in `public.devices` (as
--    `sms_source` when `business_members.is_sms_source = true`, otherwise
--    `cashier_terminal`) and ensures an active `public.device_assignments` row
--    while keeping `public.devices` INSERT/UPDATE RLS restricted to
--    owner/admin/manager.
-- 2. `public.update_cashier_device_heartbeat(...)`: SECURITY DEFINER RPC that
--    updates `last_seen_at` for a device actively assigned to the calling
--    authenticated member.
-- 3. `public.complete_staff_password_rotation()`: SECURITY DEFINER RPC that
--    clears `must_change_password = false` for the calling authenticated
--    member without opening `public.business_members` UPDATE RLS to staff.
-- =============================================================================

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

  SELECT d.id
    INTO v_device_id
  FROM public.devices d
  WHERE d.business_id = p_business_id
    AND d.device_key = v_clean_key
  LIMIT 1;

  IF v_device_id IS NOT NULL THEN
    UPDATE public.devices
    SET
      branch_id = p_branch_id,
      device_name = v_clean_name,
      device_type = v_device_type,
      platform = v_clean_platform,
      os_version = p_os_version,
      api_level = p_api_level,
      app_version = p_app_version,
      device_manufacturer = p_device_manufacturer,
      device_model = p_device_model,
      is_active = true,
      last_seen_at = now(),
      revoked_at = NULL
    WHERE id = v_device_id;
  ELSE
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
    RETURNING id INTO v_device_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.device_assignments da
    WHERE da.business_id = p_business_id
      AND da.device_id = v_device_id
      AND da.member_id = v_member_id
      AND da.is_active = true
  ) THEN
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
    );
  END IF;

  RETURN jsonb_build_object(
    'device_id', v_device_id,
    'device_type', v_device_type
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_cashier_device(
  uuid, uuid, text, text, text, text, integer, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.register_cashier_device(
  uuid, uuid, text, text, text, text, integer, text, text, text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_cashier_device_heartbeat(
  p_business_id uuid,
  p_device_id uuid,
  p_last_seen_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_member_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT bm.id
    INTO v_member_id
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_uid
    AND bm.status = 'active'
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.device_assignments da
    WHERE da.business_id = p_business_id
      AND da.device_id = p_device_id
      AND da.member_id = v_member_id
      AND da.is_active = true
  ) THEN
    RETURN false;
  END IF;

  UPDATE public.devices
  SET
    last_seen_at = COALESCE(p_last_seen_at, now()),
    is_active = true
  WHERE id = p_device_id
    AND business_id = p_business_id
    AND revoked_at IS NULL;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.update_cashier_device_heartbeat(uuid, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_cashier_device_heartbeat(uuid, uuid, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_staff_password_rotation()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  UPDATE public.business_members
  SET must_change_password = false
  WHERE user_id = v_uid
    AND status = 'active'
    AND must_change_password = true;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_staff_password_rotation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_staff_password_rotation() TO authenticated;
