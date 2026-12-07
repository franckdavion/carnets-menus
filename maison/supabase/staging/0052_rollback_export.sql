-- =====================================================================
-- ROLLBACK — EXPORT PRÉ-0052 (LECTURE SEULE)
-- Projet : staging dédié UNIQUEMENT.
-- Sortie : copier chaque résultat dans des fichiers sous
--   maison/supabase/staging/backups/pre-0052-<YYYYMMDD>/
-- Voir 0052_rollback_checklist.md pour noms de fichiers et GO/NO-GO.
--
-- NE PAS EXÉCUTER sur Production.
-- NE PAS APPLIQUER 0052 avant d'avoir archivé ces exports.
-- =====================================================================

-- ---------------------------------------------------------------------
-- E1 — Définitions (coller tel quel dans des .sql, un fichier par fonction)
-- ---------------------------------------------------------------------

-- Fichier : pre-0052-shopping_items_guard_direct.sql
SELECT pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure);

-- Fichier : pre-0052-shopping_item_key.sql
SELECT pg_get_functiondef('public.shopping_item_key(text, text)'::regprocedure);

-- Fichier : pre-0052-shopping_items_rows.sql
SELECT pg_get_functiondef('public.shopping_items_rows(uuid)'::regprocedure);

-- Si une fonction est absente (NULL), NE PAS appliquer 0052 — 0047 incomplet sur staging.

-- ---------------------------------------------------------------------
-- E2 — Privilèges EXECUTE / autres sur les helpers
-- ---------------------------------------------------------------------

-- Fichier : pre-0052-routine_privileges.tsv (exporter résultat tableau)
SELECT routine_name, grantee, privilege_type, is_grantable
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN ('shopping_items_rows', 'shopping_item_key', 'shopping_items_commit')
ORDER BY routine_name, grantee, privilege_type;

-- ---------------------------------------------------------------------
-- E3 — Trigger(s) shopping_items (nom pour re-vérification post-rollback)
-- ---------------------------------------------------------------------

-- Fichier : pre-0052-shopping_items_triggers.txt
SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS def
FROM pg_trigger
WHERE tgrelid = 'public.shopping_items'::regclass
  AND NOT tgisinternal;

-- ---------------------------------------------------------------------
-- E4 — Empreinte rapide (comparaison après rollback)
-- ---------------------------------------------------------------------

SELECT md5(pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure)) AS guard_md5,
       md5(pg_get_functiondef('public.shopping_item_key(text, text)'::regprocedure)) AS key_md5,
       md5(pg_get_functiondef('public.shopping_items_rows(uuid)'::regprocedure)) AS rows_md5;