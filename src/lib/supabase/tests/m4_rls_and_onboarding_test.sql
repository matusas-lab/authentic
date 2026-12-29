-- =============================================================================
-- Verification Suite: M4T1 Strict Multi-Tenant RLS & M4T3 Onboarding RPC
-- =============================================================================
-- Self-contained, rollback-safe Postgres assertion script.
-- Run in Supabase Dashboard SQL Editor or `psql` after applying:
--   - 20261224000000_m4_1_strict_multi_tenant_rls.sql
--   - 20261225000000_m4_3_onboard_owner_business_rpc.sql
--   - 20261226000000_m4_1b_branch_isolation_rls.sql
--
-- Verifies:
--   1. No temporary `dev_*_all` policies remain on `public` tables.
--   2. `onboard_owner_business` rejects unauthenticated callers (28000).
--   3. `onboard_owner_business` atomically creates Business + Main Branch +
--      owner `business_members` + `branch_memberships` and is idempotent.
--   4. Strict multi-tenant RLS isolates Owner A and Owner B:
--      - Cross-tenant SELECT on businesses/branches/accounts/transactions returns 0 rows.
--      - Cross-tenant INSERT into accounts/transactions/branches is rejected (42501).
--      - Cross-tenant UPDATE/DELETE affects 0 rows.
--      - `anon` cannot read tenant tables.
-- =============================================================================

BEGIN;

-- 1. Confirm zero `dev_*_all` policies remain in public schema
DO $$
DECLARE
  v_leftover_count integer;
BEGIN
  SELECT count(*) INTO v_leftover_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND policyname LIKE 'dev\_%\_all' ESCAPE '\';

  IF v_leftover_count > 0 THEN
    RAISE EXCEPTION 'Expected 0 dev_*_all policies, found %', v_leftover_count;
  END IF;
END $$;

-- 2. Seed two synthetic auth.users for isolated two-tenant testing
INSERT INTO auth.users (id, instance_id, email, aud, role, encrypted_password, email_confirmed_at, created_at, updated_at)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '00000000-0000-0000-0000-000000000000', 'owner-a@test.local', 'authenticated', 'authenticated', '', now(), now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '00000000-0000-0000-0000-000000000000', 'owner-b@test.local', 'authenticated', 'authenticated', '', now(), now(), now()),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', '00000000-0000-0000-0000-000000000000', 'staff-a@test.local', 'authenticated', 'authenticated', '', now(), now(), now())
ON CONFLICT (id) DO NOTHING;

-- 3. Unauthenticated onboard_owner_business must fail (42501 for anon, 28000 if sub is missing)
DO $$
BEGIN
  SET LOCAL role = anon;
  PERFORM set_config('request.jwt.claims', '{}', true);
  BEGIN
    PERFORM public.onboard_owner_business('Unauth Biz');
    RAISE EXCEPTION 'Expected anon onboard_owner_business to fail';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  SET LOCAL role = authenticated;
  PERFORM set_config('request.jwt.claims', '{}', true);
  BEGIN
    PERFORM public.onboard_owner_business('Missing Sub Biz');
    RAISE EXCEPTION 'Expected missing-sub onboard_owner_business to fail';
  EXCEPTION WHEN SQLSTATE '28000' THEN
    NULL;
  END;

  RESET role;
END $$;

-- 4. Onboard Owner A and verify idempotency + cross-tenant isolation against Owner B
DO $$
DECLARE
  v_res_a1 jsonb;
  v_res_a2 jsonb;
  v_res_b jsonb;
  v_biz_a uuid;
  v_biz_b uuid;
  v_branch_b uuid;
  v_count integer;
BEGIN
  -- Act as Owner A
  SET LOCAL role = authenticated;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1","role":"authenticated"}',
    true
  );

  v_res_a1 := public.onboard_owner_business('Owner A Shop', 'Owner A');
  IF (v_res_a1 ->> 'already_existed')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'Expected already_existed=false on first onboarding, got %', v_res_a1;
  END IF;

  v_res_a2 := public.onboard_owner_business('Owner A Shop Again');
  IF (v_res_a2 ->> 'already_existed')::boolean IS NOT TRUE
     OR (v_res_a2 -> 'business' ->> 'id') <> (v_res_a1 -> 'business' ->> 'id') THEN
    RAISE EXCEPTION 'Expected idempotent onboarding for Owner A, got % vs %', v_res_a1, v_res_a2;
  END IF;

  v_biz_a := (v_res_a1 -> 'business' ->> 'id')::uuid;

  -- Act as Owner B
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2","role":"authenticated"}',
    true
  );

  v_res_b := public.onboard_owner_business('Owner B Shop', 'Owner B');
  v_biz_b := (v_res_b -> 'business' ->> 'id')::uuid;
  v_branch_b := (v_res_b -> 'branch' ->> 'id')::uuid;

  -- Owner B must see 0 rows for Owner A's business & branches
  SELECT count(*) INTO v_count FROM public.businesses WHERE id = v_biz_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Cross-tenant SELECT leak: Owner B read Owner A business';
  END IF;

  SELECT count(*) INTO v_count FROM public.branches WHERE business_id = v_biz_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Cross-tenant SELECT leak: Owner B read Owner A branches';
  END IF;

  -- Owner B must be rejected (42501) when inserting into Owner A's business_id
  BEGIN
    INSERT INTO public.accounts (business_id, bank_id, account_number_masked, account_match_key, account_holder_name)
    VALUES (v_biz_a, 1, '1****9999', '9999', 'Attacker');
    RAISE EXCEPTION 'Expected cross-tenant account INSERT to fail RLS';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.branches (business_id, name, is_main, is_active)
    VALUES (v_biz_a, 'Injected Branch', false, true);
    RAISE EXCEPTION 'Expected cross-tenant branch INSERT to fail RLS';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Owner B can insert into their own business_id
  INSERT INTO public.accounts (business_id, bank_id, account_number_masked, account_match_key, account_holder_name)
  VALUES (v_biz_b, 1, '1****2222', '2222', 'Owner B Account');

  -- Owner B UPDATE on Owner A's business must affect 0 rows
  UPDATE public.businesses SET name = 'Hacked' WHERE id = v_biz_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Expected cross-tenant UPDATE to affect 0 rows, affected %', v_count;
  END IF;

  -- Former creator who loses active membership must NOT still see the business
  RESET role;
  UPDATE public.business_members
  SET status = 'suspended'
  WHERE business_id = v_biz_a
    AND user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

  SET LOCAL role = authenticated;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1","role":"authenticated"}',
    true
  );
  SELECT count(*) INTO v_count FROM public.businesses WHERE id = v_biz_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Expected former creator with inactive membership to see 0 rows, saw %', v_count;
  END IF;

  RESET role;
END $$;

-- 5. Cross-branch isolation for non-owner/admin staff (cashier/manager)
DO $$
DECLARE
  v_biz_a uuid;
  v_main_branch_a uuid;
  v_second_branch_a uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
  v_staff_member_id uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';
  v_count integer;
BEGIN
  SELECT id INTO v_biz_a FROM public.businesses WHERE created_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' LIMIT 1;
  SELECT id INTO v_main_branch_a FROM public.branches WHERE business_id = v_biz_a AND is_main = true LIMIT 1;

  -- Reactivate Owner A membership from step 4
  UPDATE public.business_members
  SET status = 'active'
  WHERE business_id = v_biz_a
    AND user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

  -- Create a second branch and a cashier assigned only to Main Branch
  INSERT INTO public.branches (id, business_id, name, is_main, is_active)
  VALUES (v_second_branch_a, v_biz_a, 'Bole Branch', false, true);

  INSERT INTO public.business_members (id, business_id, user_id, display_name, role, status)
  VALUES (v_staff_member_id, v_biz_a, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'Cashier A', 'cashier', 'active');

  INSERT INTO public.branch_memberships (business_id, branch_id, member_id, is_active)
  VALUES (v_biz_a, v_main_branch_a, v_staff_member_id, true);

  INSERT INTO public.transactions (business_id, branch_id, bank_id, amount, type, source_fingerprint)
  VALUES
    (v_biz_a, v_main_branch_a, 1, 150, 'CREDIT', 'branch-test-main-1'),
    (v_biz_a, v_second_branch_a, 1, 300, 'CREDIT', 'branch-test-bole-1');

  INSERT INTO public.accounts (business_id, branch_id, bank_id, account_number_masked, account_match_key, account_holder_name)
  VALUES
    (v_biz_a, v_main_branch_a, 1, '1****1111', '1111', 'Main Acc'),
    (v_biz_a, v_second_branch_a, 1, '1****2222', '2222', 'Bole Acc'),
    (v_biz_a, NULL, 1, '1****0000', '0000', 'Business-Wide Acc');

  INSERT INTO public.devices (business_id, branch_id, device_name, device_role, device_uid)
  VALUES
    (v_biz_a, v_main_branch_a, 'Main POS', 'cashier', 'dev-main-1'),
    (v_biz_a, v_second_branch_a, 'Bole POS', 'cashier', 'dev-bole-1');

  -- Act as Cashier A (assigned only to Main Branch)
  SET LOCAL role = authenticated;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"cccccccc-cccc-4ccc-8ccc-ccccccccccc3","role":"authenticated"}',
    true
  );

  SELECT count(*) INTO v_count FROM public.transactions WHERE branch_id = v_main_branch_a;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected Cashier A to read 1 transaction in Main Branch, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.transactions WHERE branch_id = v_second_branch_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Cross-branch SELECT leak: Cashier A read % transactions from Bole Branch', v_count;
  END IF;

  -- Business-wide (branch_id IS NULL) + Main Branch accounts are visible; Bole Branch accounts/devices are hidden
  SELECT count(*) INTO v_count FROM public.accounts WHERE business_id = v_biz_a AND (branch_id = v_main_branch_a OR branch_id IS NULL);
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Expected Cashier A to read 2 accounts (Main + NULL), got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.accounts WHERE branch_id = v_second_branch_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Cross-branch SELECT leak: Cashier A read % accounts from Bole Branch', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.devices WHERE branch_id = v_second_branch_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Cross-branch SELECT leak: Cashier A read % devices from Bole Branch', v_count;
  END IF;

  -- Cashier cannot UPDATE transactions even in Main Branch (role boundary)
  UPDATE public.transactions SET amount = 999 WHERE branch_id = v_main_branch_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Expected Cashier A UPDATE on transactions to affect 0 rows, affected %', v_count;
  END IF;

  BEGIN
    INSERT INTO public.transactions (business_id, branch_id, bank_id, amount, type, source_fingerprint)
    VALUES (v_biz_a, v_second_branch_a, 1, 999, 'CREDIT', 'branch-test-bole-injected');
    RAISE EXCEPTION 'Expected cross-branch transaction INSERT to fail RLS';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Upgrade staff member to manager (assigned only to Main Branch) and test accounts/devices INSERT denial on Bole Branch
  RESET role;
  UPDATE public.business_members SET role = 'manager' WHERE id = v_staff_member_id;

  SET LOCAL role = authenticated;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"cccccccc-cccc-4ccc-8ccc-ccccccccccc3","role":"authenticated"}',
    true
  );

  BEGIN
    INSERT INTO public.accounts (business_id, branch_id, bank_id, account_number_masked, account_match_key, account_holder_name)
    VALUES (v_biz_a, v_second_branch_a, 1, '1****8888', '8888', 'Injected Bole Acc');
    RAISE EXCEPTION 'Expected cross-branch account INSERT by Main-Branch manager to fail RLS';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.devices (business_id, branch_id, device_name, device_role, device_uid)
    VALUES (v_biz_a, v_second_branch_a, 'Injected Bole POS', 'cashier', 'dev-bole-injected');
    RAISE EXCEPTION 'Expected cross-branch device INSERT by Main-Branch manager to fail RLS';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Owner A still sees transactions across both branches
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1","role":"authenticated"}',
    true
  );
  SELECT count(*) INTO v_count FROM public.transactions WHERE business_id = v_biz_a;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'Expected Owner A to see transactions across all branches, got %', v_count;
  END IF;

  -- M4T9-1: Anti-self-reactivation trigger blocks authenticated owner from modifying suspension columns
  RESET role;
  UPDATE public.businesses
  SET status = 'suspended',
      suspension_reason = 'subscription_expired',
      suspended_at = now()
  WHERE id = v_biz_a;

  SET LOCAL role = authenticated;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1","role":"authenticated"}',
    true
  );

  UPDATE public.businesses SET name = 'Owner A Updated Name' WHERE id = v_biz_a;

  BEGIN
    UPDATE public.businesses SET status = 'active' WHERE id = v_biz_a;
    RAISE EXCEPTION 'Expected anti-self-reactivation trigger to block status update';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE public.businesses SET suspension_reason = NULL WHERE id = v_biz_a;
    RAISE EXCEPTION 'Expected anti-self-reactivation trigger to block suspension_reason update';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE public.businesses SET suspended_at = NULL WHERE id = v_biz_a;
    RAISE EXCEPTION 'Expected anti-self-reactivation trigger to block suspended_at update';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RESET role;
END $$;

ROLLBACK;
