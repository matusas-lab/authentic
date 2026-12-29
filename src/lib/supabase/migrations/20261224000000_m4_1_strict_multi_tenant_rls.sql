-- =============================================================================
-- Migration: 20261224000000_m4_1_strict_multi_tenant_rls.sql
-- Authentic MVP Milestone 4, Ticket 1: Strict Multi-Tenant RLS
-- =============================================================================
-- Replaces temporary pre-auth `dev_*_all` policies (USING (true) WITH CHECK (true)
-- to authenticated, anon on all 16 public tables) with strict multi-tenant
-- row-level security enforcing business_id / branch_id isolation and role
-- boundaries. After this migration, each authenticated Owner can only read/write
-- rows belonging to their own business (and branch); cross-tenant access is
-- rejected by Postgres.
--
-- Role model (from public.business_members.role):
--   owner      - full access to their business
--   admin      - full access to their business
--   manager    - create/update access (no delete)
--   cashier    - read + create transactions (limited write)
--   viewer     - read only
--
-- All data policies are granted TO authenticated only (anon is excluded now that
-- real Owner authentication exists). Read-only catalog tables (banks,
-- sms_patterns) are SELECT-only for authenticated clients; no client writes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ensure RLS is enabled (and forced) on all 16 public tables
-- -----------------------------------------------------------------------------

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses FORCE ROW LEVEL SECURITY;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches FORCE ROW LEVEL SECURITY;

ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members FORCE ROW LEVEL SECURITY;

ALTER TABLE public.branch_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.device_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_assignments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.device_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_bank_accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;

ALTER TABLE public.auto_category_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_category_rules FORCE ROW LEVEL SECURITY;

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.failed_parses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.failed_parses FORCE ROW LEVEL SECURITY;

ALTER TABLE public.loan_debt_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_debt_entries FORCE ROW LEVEL SECURITY;

ALTER TABLE public.loan_debt_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_debt_repayments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.sms_patterns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_patterns FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. Private RLS helper & supporting index (prevents business_members recursion)
-- -----------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS private;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE INDEX IF NOT EXISTS idx_business_members_user_active
  ON public.business_members (user_id, business_id, role)
  WHERE status = 'active';

CREATE OR REPLACE FUNCTION private.get_my_business_ids(p_roles text[] DEFAULT NULL)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT bm.business_id
  FROM public.business_members bm
  WHERE bm.user_id = (SELECT auth.uid())
    AND bm.status = 'active'
    AND (p_roles IS NULL OR bm.role = ANY (p_roles));
$$;

REVOKE ALL ON FUNCTION private.get_my_business_ids(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_business_ids(text[]) TO authenticated;

CREATE OR REPLACE FUNCTION private.is_unclaimed_created_business(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.businesses b
    WHERE b.id = p_business_id
      AND b.created_by = (SELECT auth.uid())
      AND NOT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = b.id
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_unclaimed_created_business(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_unclaimed_created_business(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. DROP temporary pre-auth dev policies (all 16 public tables)
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "dev_businesses_all" ON public.businesses;
DROP POLICY IF EXISTS "dev_branches_all" ON public.branches;
DROP POLICY IF EXISTS "dev_business_members_all" ON public.business_members;
DROP POLICY IF EXISTS "dev_branch_memberships_all" ON public.branch_memberships;
DROP POLICY IF EXISTS "dev_devices_all" ON public.devices;
DROP POLICY IF EXISTS "dev_device_assignments_all" ON public.device_assignments;
DROP POLICY IF EXISTS "dev_device_bank_accounts_all" ON public.device_bank_accounts;
DROP POLICY IF EXISTS "dev_accounts_all" ON public.accounts;
DROP POLICY IF EXISTS "dev_categories_all" ON public.categories;
DROP POLICY IF EXISTS "dev_auto_category_rules_all" ON public.auto_category_rules;
DROP POLICY IF EXISTS "dev_transactions_all" ON public.transactions;
DROP POLICY IF EXISTS "dev_failed_parses_all" ON public.failed_parses;
DROP POLICY IF EXISTS "dev_loan_debt_entries_all" ON public.loan_debt_entries;
DROP POLICY IF EXISTS "dev_loan_debt_repayments_all" ON public.loan_debt_repayments;
DROP POLICY IF EXISTS "dev_sms_patterns_all" ON public.sms_patterns;

-- banks had a select-only policy (not a dev_*_all), replace it too
DROP POLICY IF EXISTS "banks_select_policy" ON public.banks;

-- -----------------------------------------------------------------------------
-- 4. businesses — Owner creates their own business (created_by = auth.uid())
--    Creator can SELECT only while the business has no members yet (atomic
--    onboarding window); once members exist, active membership is required.
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "businesses_select_own_membership" ON public.businesses;
CREATE POLICY "businesses_select_own_membership" ON public.businesses
  FOR SELECT TO authenticated
  USING (
    id IN (SELECT private.get_my_business_ids())
    OR private.is_unclaimed_created_business(id)
  );

DROP POLICY IF EXISTS "businesses_insert_owner_creates" ON public.businesses;
CREATE POLICY "businesses_insert_owner_creates" ON public.businesses
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "businesses_update_owner_admin" ON public.businesses;
CREATE POLICY "businesses_update_owner_admin" ON public.businesses
  FOR UPDATE TO authenticated
  USING (id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])))
  WITH CHECK (id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "businesses_delete_owner_admin" ON public.businesses;
CREATE POLICY "businesses_delete_owner_admin" ON public.businesses
  FOR DELETE TO authenticated
  USING (id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 5. branches — scoped to the user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "branches_select_own_business" ON public.branches;
CREATE POLICY "branches_select_own_business" ON public.branches
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "branches_insert_own_business_owner_admin_manager" ON public.branches;
CREATE POLICY "branches_insert_own_business_owner_admin_manager" ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "branches_update_own_business_owner_admin_manager" ON public.branches;
CREATE POLICY "branches_update_own_business_owner_admin_manager" ON public.branches
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "branches_delete_own_business_owner_admin" ON public.branches;
CREATE POLICY "branches_delete_own_business_owner_admin" ON public.branches
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 6. business_members — read own membership or members of managed business
--    Uses private.get_my_business_ids() to avoid self-referencing RLS recursion.
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "business_members_select_own_or_manage" ON public.business_members;
CREATE POLICY "business_members_select_own_or_manage" ON public.business_members
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin']))
  );

DROP POLICY IF EXISTS "business_members_insert_owner_or_created_business" ON public.business_members;
CREATE POLICY "business_members_insert_owner_or_created_business" ON public.business_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = (SELECT auth.uid())
      AND role = 'owner'
      AND business_id IN (
        SELECT id
        FROM public.businesses
        WHERE created_by = (SELECT auth.uid())
      )
    )
    OR business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin']))
  );

-- Update: owner/admin manage members of their business; self-update not granted
DROP POLICY IF EXISTS "business_members_update_owner_admin_manage" ON public.business_members;
CREATE POLICY "business_members_update_owner_admin_manage" ON public.business_members
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "business_members_delete_owner_admin_manage" ON public.business_members;
CREATE POLICY "business_members_delete_owner_admin_manage" ON public.business_members
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 7. branch_memberships — scoped to user's active business (owner/admin write)
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "branch_memberships_select_own_business" ON public.branch_memberships;
CREATE POLICY "branch_memberships_select_own_business" ON public.branch_memberships
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "branch_memberships_insert_own_business_owner_admin" ON public.branch_memberships;
CREATE POLICY "branch_memberships_insert_own_business_owner_admin" ON public.branch_memberships
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "branch_memberships_update_own_business_owner_admin" ON public.branch_memberships;
CREATE POLICY "branch_memberships_update_own_business_owner_admin" ON public.branch_memberships
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "branch_memberships_delete_own_business_owner_admin" ON public.branch_memberships;
CREATE POLICY "branch_memberships_delete_own_business_owner_admin" ON public.branch_memberships
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 8. devices / device_assignments / device_bank_accounts — device tables
--    scoped to user's active business (owner/admin/manager write)
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "devices_select_own_business" ON public.devices;
CREATE POLICY "devices_select_own_business" ON public.devices
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "devices_insert_own_business_owner_admin_manager" ON public.devices;
CREATE POLICY "devices_insert_own_business_owner_admin_manager" ON public.devices
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "devices_update_own_business_owner_admin_manager" ON public.devices;
CREATE POLICY "devices_update_own_business_owner_admin_manager" ON public.devices
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "devices_delete_own_business_owner_admin" ON public.devices;
CREATE POLICY "devices_delete_own_business_owner_admin" ON public.devices
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "device_assignments_select_own_business" ON public.device_assignments;
CREATE POLICY "device_assignments_select_own_business" ON public.device_assignments
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "device_assignments_insert_own_business_owner_admin_manager" ON public.device_assignments;
CREATE POLICY "device_assignments_insert_own_business_owner_admin_manager" ON public.device_assignments
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "device_assignments_update_own_business_owner_admin_manager" ON public.device_assignments;
CREATE POLICY "device_assignments_update_own_business_owner_admin_manager" ON public.device_assignments
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "device_assignments_delete_own_business_owner_admin" ON public.device_assignments;
CREATE POLICY "device_assignments_delete_own_business_owner_admin" ON public.device_assignments
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "device_bank_accounts_select_own_business" ON public.device_bank_accounts;
CREATE POLICY "device_bank_accounts_select_own_business" ON public.device_bank_accounts
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "device_bank_accounts_insert_own_business_owner_admin_manager" ON public.device_bank_accounts;
CREATE POLICY "device_bank_accounts_insert_own_business_owner_admin_manager" ON public.device_bank_accounts
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "device_bank_accounts_update_own_business_owner_admin_manager" ON public.device_bank_accounts;
CREATE POLICY "device_bank_accounts_update_own_business_owner_admin_manager" ON public.device_bank_accounts
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "device_bank_accounts_delete_own_business_owner_admin" ON public.device_bank_accounts;
CREATE POLICY "device_bank_accounts_delete_own_business_owner_admin" ON public.device_bank_accounts
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 9. accounts — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "accounts_select_own_business" ON public.accounts;
CREATE POLICY "accounts_select_own_business" ON public.accounts
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "accounts_insert_own_business_owner_admin_manager" ON public.accounts;
CREATE POLICY "accounts_insert_own_business_owner_admin_manager" ON public.accounts
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "accounts_update_own_business_owner_admin_manager" ON public.accounts;
CREATE POLICY "accounts_update_own_business_owner_admin_manager" ON public.accounts
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "accounts_delete_own_business_owner_admin" ON public.accounts;
CREATE POLICY "accounts_delete_own_business_owner_admin" ON public.accounts
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 10. categories — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "categories_select_own_business" ON public.categories;
CREATE POLICY "categories_select_own_business" ON public.categories
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "categories_insert_own_business_owner_admin_manager" ON public.categories;
CREATE POLICY "categories_insert_own_business_owner_admin_manager" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "categories_update_own_business_owner_admin_manager" ON public.categories;
CREATE POLICY "categories_update_own_business_owner_admin_manager" ON public.categories
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "categories_delete_own_business_owner_admin" ON public.categories;
CREATE POLICY "categories_delete_own_business_owner_admin" ON public.categories
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 11. auto_category_rules — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "auto_category_rules_select_own_business" ON public.auto_category_rules;
CREATE POLICY "auto_category_rules_select_own_business" ON public.auto_category_rules
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "auto_category_rules_insert_own_business_owner_admin_manager" ON public.auto_category_rules;
CREATE POLICY "auto_category_rules_insert_own_business_owner_admin_manager" ON public.auto_category_rules
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "auto_category_rules_update_own_business_owner_admin_manager" ON public.auto_category_rules;
CREATE POLICY "auto_category_rules_update_own_business_owner_admin_manager" ON public.auto_category_rules
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "auto_category_rules_delete_own_business_owner_admin" ON public.auto_category_rules;
CREATE POLICY "auto_category_rules_delete_own_business_owner_admin" ON public.auto_category_rules
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 12. transactions — scoped to user's active business
--     Active members (owner/admin/manager/cashier) can INSERT;
--     owner/admin/manager can UPDATE; only owner/admin can DELETE.
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "transactions_select_own_business" ON public.transactions;
CREATE POLICY "transactions_select_own_business" ON public.transactions
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "transactions_insert_active_member" ON public.transactions;
CREATE POLICY "transactions_insert_active_member" ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager', 'cashier'])));

DROP POLICY IF EXISTS "transactions_update_owner_admin_manager" ON public.transactions;
CREATE POLICY "transactions_update_owner_admin_manager" ON public.transactions
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "transactions_delete_owner_admin" ON public.transactions;
CREATE POLICY "transactions_delete_owner_admin" ON public.transactions
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 13. failed_parses — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "failed_parses_select_own_business" ON public.failed_parses;
CREATE POLICY "failed_parses_select_own_business" ON public.failed_parses
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "failed_parses_insert_active_member" ON public.failed_parses;
DROP POLICY IF EXISTS "failed_parses_insert_owner_admin_manager" ON public.failed_parses;
CREATE POLICY "failed_parses_insert_owner_admin_manager" ON public.failed_parses
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "failed_parses_update_owner_admin" ON public.failed_parses;
CREATE POLICY "failed_parses_update_owner_admin" ON public.failed_parses
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

DROP POLICY IF EXISTS "failed_parses_delete_owner_admin" ON public.failed_parses;
CREATE POLICY "failed_parses_delete_owner_admin" ON public.failed_parses
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 14. loan_debt_entries — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "loan_debt_entries_select_own_business" ON public.loan_debt_entries;
CREATE POLICY "loan_debt_entries_select_own_business" ON public.loan_debt_entries
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "loan_debt_entries_insert_own_business_owner_admin_manager" ON public.loan_debt_entries;
CREATE POLICY "loan_debt_entries_insert_own_business_owner_admin_manager" ON public.loan_debt_entries
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "loan_debt_entries_update_own_business_owner_admin_manager" ON public.loan_debt_entries;
CREATE POLICY "loan_debt_entries_update_own_business_owner_admin_manager" ON public.loan_debt_entries
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "loan_debt_entries_delete_own_business_owner_admin" ON public.loan_debt_entries;
CREATE POLICY "loan_debt_entries_delete_own_business_owner_admin" ON public.loan_debt_entries
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 15. loan_debt_repayments — scoped to user's active business
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "loan_debt_repayments_select_own_business" ON public.loan_debt_repayments;
CREATE POLICY "loan_debt_repayments_select_own_business" ON public.loan_debt_repayments
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids()));

DROP POLICY IF EXISTS "loan_debt_repayments_insert_own_business_owner_admin_manager" ON public.loan_debt_repayments;
CREATE POLICY "loan_debt_repayments_insert_own_business_owner_admin_manager" ON public.loan_debt_repayments
  FOR INSERT TO authenticated
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "loan_debt_repayments_update_own_business_owner_admin_manager" ON public.loan_debt_repayments;
CREATE POLICY "loan_debt_repayments_update_own_business_owner_admin_manager" ON public.loan_debt_repayments
  FOR UPDATE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])))
  WITH CHECK (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin', 'manager'])));

DROP POLICY IF EXISTS "loan_debt_repayments_delete_own_business_owner_admin" ON public.loan_debt_repayments;
CREATE POLICY "loan_debt_repayments_delete_own_business_owner_admin" ON public.loan_debt_repayments
  FOR DELETE TO authenticated
  USING (business_id IN (SELECT private.get_my_business_ids(ARRAY['owner', 'admin'])));

-- -----------------------------------------------------------------------------
-- 16. sms_patterns & banks — read-only catalogs for authenticated clients
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "sms_patterns_select_authenticated" ON public.sms_patterns;
CREATE POLICY "sms_patterns_select_authenticated" ON public.sms_patterns
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "banks_select_authenticated" ON public.banks;
CREATE POLICY "banks_select_authenticated" ON public.banks
  FOR SELECT TO authenticated
  USING (true);
