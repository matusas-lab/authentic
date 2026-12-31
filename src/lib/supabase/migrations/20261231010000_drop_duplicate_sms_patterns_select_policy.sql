-- =============================================================================
-- Migration: 20261231010000_drop_duplicate_sms_patterns_select_policy.sql
-- Removes redundant `sms_patterns_select_authenticated` policy on
-- `public.sms_patterns` because `sms_patterns_select_policy` already permits
-- `SELECT` for `{anon, authenticated}` with `USING (true)`.
-- Resolves Supabase Performance Advisor `0006_multiple_permissive_policies`.
-- =============================================================================

DROP POLICY IF EXISTS "sms_patterns_select_authenticated" ON public.sms_patterns;
