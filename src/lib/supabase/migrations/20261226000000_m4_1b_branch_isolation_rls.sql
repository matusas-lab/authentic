-- =============================================================================
-- Migration: 20261226000000_m4_1b_branch_isolation_rls.sql
-- Authentic MVP Milestone 4: Branch-Level RLS Isolation
-- =============================================================================
-- Tightens branch-scoped tables (`devices`, `accounts`, `transactions`) with
-- `private.can_access_branch(business_id, branch_id, p_roles)`:
--   - `owner` / `admin`: access all branches in their active business.
--   - `manager` / `cashier` / `viewer`: access rows with `branch_id IS NULL`
--     (business-wide) or branches where they hold an active `branch_memberships`
--     row.
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_branch_memberships_active_lookup
  ON public.branch_memberships (business_id, member_id, branch_id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION private.can_access_branch(
  p_business_id uuid,
  p_branch_id uuid,
  p_roles text[] DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_members bm
    WHERE bm.user_id = (SELECT auth.uid())
      AND bm.business_id = p_business_id
      AND bm.status = 'active'
      AND (p_roles IS NULL OR bm.role = ANY (p_roles))
      AND (
        bm.role IN ('owner', 'admin')
        OR p_branch_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.branch_memberships br_m
          WHERE br_m.business_id = p_business_id
            AND br_m.member_id = bm.id
            AND br_m.branch_id = p_branch_id
            AND br_m.is_active = true
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.can_access_branch(uuid, uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_access_branch(uuid, uuid, text[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- 1. devices
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "devices_select_own_business" ON public.devices;
CREATE POLICY "devices_select_own_business" ON public.devices
  FOR SELECT TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id)));

DROP POLICY IF EXISTS "devices_insert_own_business_owner_admin_manager" ON public.devices;
CREATE POLICY "devices_insert_own_business_owner_admin_manager" ON public.devices
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "devices_update_own_business_owner_admin_manager" ON public.devices;
CREATE POLICY "devices_update_own_business_owner_admin_manager" ON public.devices
  FOR UPDATE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "devices_delete_own_business_owner_admin" ON public.devices;
CREATE POLICY "devices_delete_own_business_owner_admin" ON public.devices
  FOR DELETE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 2. accounts
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "accounts_select_own_business" ON public.accounts;
CREATE POLICY "accounts_select_own_business" ON public.accounts
  FOR SELECT TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id)));

DROP POLICY IF EXISTS "accounts_insert_own_business_owner_admin_manager" ON public.accounts;
CREATE POLICY "accounts_insert_own_business_owner_admin_manager" ON public.accounts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "accounts_update_own_business_owner_admin_manager" ON public.accounts;
CREATE POLICY "accounts_update_own_business_owner_admin_manager" ON public.accounts
  FOR UPDATE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "accounts_delete_own_business_owner_admin" ON public.accounts;
CREATE POLICY "accounts_delete_own_business_owner_admin" ON public.accounts
  FOR DELETE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 3. transactions
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "transactions_select_own_business" ON public.transactions;
CREATE POLICY "transactions_select_own_business" ON public.transactions
  FOR SELECT TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id)));

DROP POLICY IF EXISTS "transactions_insert_active_member" ON public.transactions;
CREATE POLICY "transactions_insert_active_member" ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager', 'cashier'])));

DROP POLICY IF EXISTS "transactions_update_owner_admin_manager" ON public.transactions;
CREATE POLICY "transactions_update_owner_admin_manager" ON public.transactions
  FOR UPDATE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "transactions_delete_owner_admin" ON public.transactions;
CREATE POLICY "transactions_delete_owner_admin" ON public.transactions
  FOR DELETE TO authenticated
  USING ((SELECT private.can_access_branch(business_id, branch_id, ARRAY['owner', 'admin'])));
