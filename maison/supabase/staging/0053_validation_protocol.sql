-- =====================================================================
-- VALIDATION POST-MIGRATION — 0053 (lecture seule)
-- Exécuter après apply manuel de prepared/0053_shopping_finish_restore_gate_xid8.sql
-- NE PAS exécuter sur Production sans GO ; aucune écriture métier requise ici.
-- =====================================================================

-- ---------------------------------------------------------------------
-- P0 — Pré-check (optionnel avant apply)
-- ---------------------------------------------------------------------
SELECT count(*)::int AS restore_gate_rows
FROM public.shopping_finish_restore_gate;
-- Attendu avant apply : 0 (sinon variante ALTER, voir 0053_rollback.md)

-- ---------------------------------------------------------------------
-- P1 — Typage aligné sur shopping_commit_gate
-- ---------------------------------------------------------------------
SELECT table_name, column_name, udt_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('shopping_finish_restore_gate', 'shopping_commit_gate')
  AND column_name = 'xid'
ORDER BY table_name;
-- Attendu : les deux colonnes udt_name = xid8

-- ---------------------------------------------------------------------
-- P2 — Pas de régression comparateur guard (pas d'erreur 42883)
-- ---------------------------------------------------------------------
SELECT EXISTS (
  SELECT 1
  FROM public.shopping_finish_restore_gate g
  WHERE g.xid = pg_current_xact_id()
) AS finish_restore_branch_compiles;

SELECT EXISTS (
  SELECT 1
  FROM public.shopping_commit_gate g
  WHERE g.xid = pg_current_xact_id()
) AS commit_gate_branch_compiles;
-- Attendu : deux lignes true/false sans exception SQL

-- ---------------------------------------------------------------------
-- P3 — Guard 0052 inchangé (branches finish + commit)
-- ---------------------------------------------------------------------
SELECT pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure)
  LIKE '%shopping_finish_restore_gate%' AS guard_finish_branch,
  pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure)
  LIKE '%shopping_commit_gate%' AS guard_commit_branch;
-- Attendu : true, true

SELECT tgenabled
FROM pg_trigger
WHERE tgrelid = 'public.shopping_items'::regclass
  AND tgname = 'shopping_items_guard_direct';
-- Attendu : O

-- ---------------------------------------------------------------------
-- P4 — shopping_items_commit : signature 5 args inchangée
-- ---------------------------------------------------------------------
SELECT pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'shopping_items_commit';
-- Attendu : p_household uuid, p_expected_rev bigint, p_base jsonb, p_next jsonb, p_touched jsonb

SELECT has_function_privilege('authenticated', 'public.shopping_items_commit(uuid,bigint,jsonb,jsonb,jsonb)', 'EXECUTE') AS auth_commit;
-- Attendu : true

-- ---------------------------------------------------------------------
-- P5 — Droits table finish_restore (identiques 0052)
-- ---------------------------------------------------------------------
SELECT grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name = 'shopping_finish_restore_gate'
ORDER BY grantee, privilege_type;
-- Attendu : aucune ligne pour anon / authenticated (REVOKE ALL effectif)

SELECT c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'shopping_finish_restore_gate';
-- Attendu : false (table interne, comme commit_gate)

-- ---------------------------------------------------------------------
-- P6 — Finish RPC : insert porte toujours xid8-ready (corps inchangé)
-- ---------------------------------------------------------------------
SELECT pg_get_functiondef(p.oid) LIKE '%shopping_finish_restore_gate%'
   AND pg_get_functiondef(p.oid) LIKE '%pg_current_xact_id()%'
  AS undo_inserts_restore_gate
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'shopping_finish_undo';
-- Attendu : true

-- ---------------------------------------------------------------------
-- P7 — smoke RPC (staging uniquement, JWT membre, une ligne test)
-- Exécuter shopping_items_commit avec touched done sur une clé de test.
-- Attendu : ok true, pas de 42883 dans postgres_logs / edge_logs.
-- =====================================================================