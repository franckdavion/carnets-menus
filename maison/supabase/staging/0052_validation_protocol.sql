-- =====================================================================
-- VALIDATION STAGING — Snapshot Courses 0052
-- À exécuter UNIQUEMENT sur un projet Supabase staging dédié.
-- NE PAS exécuter sur Production / foyer réel Franck–Christine.
--
-- Documentation : 0052_staging_validation.md
-- Scénarios détaillés : 0052_scenarios_s1_s9.md
-- Registre UUID : 0052_staging_uuid_ledger.template.md
-- Export rollback : 0052_rollback_export.sql → staging/backups/pre-0052-<date>/
--
-- MODES D'EXÉCUTION :
-- • SQL-R  : SQL Editor, lecture / INSERT test S2 avec JWT utilisateur A actif
-- • SQL-SR : Service role / postgres (S8, phase 5, partie phase 1)
-- • RPC-A/B: Client Supabase + JWT (voir scénarios)
--
-- ORDRE :
--   0 inventaire (sans 0.5)
--   1 création foyers + seed + remplir registre UUID
--   0.5 shopHold
--   R export rollback (0052_rollback_export.sql) + checklist R1–R5
--   APPLY prepared/0052_shopping_finish_snapshot.sql (hors ce fichier, GO explicite)
--   2 post-checks
--   3 scénarios S1–S9 (0052_scenarios_s1_s9.md)
--   4 lecture
--   5 nettoyage (manuel, commenté, allowlist UUID)
-- =====================================================================

-- ---------------------------------------------------------------------
-- PHASE 0 — Inventaire pré-migration (SQL-R, toutes colonnes)
-- ---------------------------------------------------------------------

-- 0.1 0047 présent
SELECT proname, pg_get_function_arguments(oid) AS args
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
    'shopping_items_commit',
    'shopping_items_guard_direct',
    'shopping_items_rows',
    'shopping_item_key'
  )
ORDER BY 1;

-- 0.2 Trigger guard sur shopping_items
SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS def
FROM pg_trigger
WHERE tgrelid = 'public.shopping_items'::regclass
  AND NOT tgisinternal;

-- 0.3 shopping_commit_gate existe
SELECT to_regclass('public.shopping_commit_gate') AS shopping_commit_gate;

-- 0.4 Colonnes attendues
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('shopping_items', 'households')
  AND column_name IN ('unit', 'shopping_rev');

-- 0.5 shopHold — APRÈS phase 1 (remplacer HH_A)
-- SELECT h.id, h.name, h.carnet_user, (us.menu->'menu'->>'shopHold')::boolean AS shop_hold
-- FROM public.households h
-- LEFT JOIN public.user_state us ON us.user_id = h.carnet_user
-- WHERE h.id = 'HH_A'::uuid;
-- Attendu : shop_hold IS TRUE pour valider S2/S3 avec garde 0047.

-- ---------------------------------------------------------------------
-- PHASE 1 — Création foyers et seed (voir 0052_staging_validation.md § Phase 1)
-- ---------------------------------------------------------------------
--
-- 1.1 AUTH (Dashboard staging, pas Production)
--     Créer deux utilisateurs : staging-0052-user-a@… , staging-0052-user-b@…
--     Noter STAGING_USER_A, STAGING_USER_B dans le registre UUID.
--
-- 1.2 Foyer A (RPC-A, JWT user A) : public.create_household('Foyer A', 'Testeur A')
--     → HH_A ; UPDATE name = '[STAGING-0052] Foyer A' (SQL-SR ou RPC selon politique).
--
-- 1.3 Foyer B (RPC-B, JWT user B) : create_household pour B seul
--     → HH_B ; name = '[STAGING-0052] Foyer B'.
--     User A ne doit PAS être membre de B (vérifier household_members).
--
-- 1.4 shopHold foyer A (SQL-SR sur user_state lié à carnet_user de HH_A)
--     Aligner sur protocole 0047 : menu.shopHold = true dans user_state.menu.
--
-- 1.5 Seed minimum (RPC-A, shopping_items_commit, 5 args) — 2 lignes sans doublon de clé :
--     • carnet:staging-pommes — Pommes, done false
--     • x:farine — Farine, source x:farine, done false
--     Noter shopping_rev R0 et les id UUID des lignes dans le registre.
--
-- 1.6 Contrôle membre / RLS
-- SELECT hm.household_id, hm.user_id, h.name
-- FROM household_members hm JOIN households h ON h.id = hm.household_id
-- WHERE h.name LIKE '[STAGING-0052]%'
-- ORDER BY h.name;
--
-- Phase 1 ne modifie aucun foyer hors préfixe [STAGING-0052].

-- ---------------------------------------------------------------------
-- PHASE R — Export rollback (AVANT apply 0052)
-- Exécuter le fichier : 0052_rollback_export.sql
-- Compléter : 0052_rollback_checklist.md R1–R5
-- =====================================================================

-- ---------------------------------------------------------------------
-- PHASE 2 — Après application manuelle de prepared/0052_shopping_finish_snapshot.sql
-- ---------------------------------------------------------------------

-- 2.1 Objets créés
SELECT to_regclass('public.shopping_finish_snapshots') AS snaps;
SELECT to_regclass('public.shopping_finish_restore_gate') AS restore_gate;

-- 2.2 Guard remplacé contient finish_restore
SELECT pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure)
  LIKE '%shopping_finish_restore_gate%' AS guard_has_finish_branch;

-- 2.3 shopping_items_rows non exécutable par authenticated
SELECT has_function_privilege('authenticated', 'public.shopping_items_rows(uuid)', 'EXECUTE') AS rows_exec_auth;
-- Attendu : FALSE

-- 2.4 RPC finish
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name LIKE 'shopping_finish_%';
-- Attendu : EXECUTE pour authenticated sur begin, active, undo

-- ---------------------------------------------------------------------
-- PHASE 3 — Scénarios S1–S9
-- Détail pas à pas : 0052_scenarios_s1_s9.md (ne pas lancer ce fichier en bloc)
-- ---------------------------------------------------------------------

-- S2 uniquement — requête négative exécutable (SQL Editor avec JWT A, HH_A du registre) :
-- INSERT INTO public.shopping_items (household_id, name, qty, unit, aisle, done, source)
-- VALUES ('HH_A'::uuid, 'DirectInterdit', '', '', 'Divers', false, 'x');
-- Attendu : ERROR courses_direct_write_refused

-- ---------------------------------------------------------------------
-- PHASE 4 — Vérifications post-scénario (SQL-R)
-- ---------------------------------------------------------------------

-- SELECT id, finish_token, shop_rev, restored_at IS NOT NULL AS restored,
--        expires_at > now() AS active, jsonb_object_length(shop_rows) AS rows
-- FROM public.shopping_finish_snapshots
-- WHERE household_id = 'HH_A'::uuid
-- ORDER BY created_at DESC LIMIT 5;
-- SELECT shopping_rev FROM public.households WHERE id = 'HH_A'::uuid;

-- ---------------------------------------------------------------------
-- PHASE 5 — Nettoyage (SQL-SR, BLOC COMMENTÉ — décommenter manuellement)
-- Double garde : préfixe nom ET allowlist UUID (registre template)
-- ---------------------------------------------------------------------

/*
-- Étape A — Contrôle humain obligatoire (DOIT retourner exactement 2 lignes attendues) :
SELECT id, name FROM public.households
WHERE id IN (
  'REMPLACER_HH_A'::uuid,
  'REMPLACER_HH_B'::uuid
)
AND name LIKE '[STAGING-0052]%';

-- Si 0 ou >2 lignes, ou nom incorrect : ABORT, ne pas DELETE.

BEGIN;

DELETE FROM public.shopping_finish_snapshots
WHERE household_id IN ('REMPLACER_HH_A'::uuid, 'REMPLACER_HH_B'::uuid)
  AND household_id IN (
    SELECT id FROM public.households
    WHERE name LIKE '[STAGING-0052]%'
      AND id IN ('REMPLACER_HH_A'::uuid, 'REMPLACER_HH_B'::uuid)
  );

DELETE FROM public.shopping_items
WHERE household_id IN ('REMPLACER_HH_A'::uuid, 'REMPLACER_HH_B'::uuid)
  AND household_id IN (
    SELECT id FROM public.households
    WHERE name LIKE '[STAGING-0052]%'
      AND id IN ('REMPLACER_HH_A'::uuid, 'REMPLACER_HH_B'::uuid)
  );

-- Optionnel : household_members, households (uniquement si créés pour 0052)

COMMIT;
*/