# Rollback et variantes — migration 0053

## Objet

Corriger `shopping_finish_restore_gate.xid` : `bigint` → `xid8` (alignement `shopping_commit_gate`).

**Ne pas** revenir à `bigint` après correction : cela réintroduit SQLSTATE **42883** et bloque à nouveau tous les commits Courses.

---

## Sauvegarde pré-0053 (recommandée avant apply Production)

Exécuter en lecture / export (SQL Editor) :

```sql
SELECT count(*) AS restore_gate_rows FROM public.shopping_finish_restore_gate;

SELECT column_name, udt_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'shopping_finish_restore_gate';

SELECT pg_get_functiondef('public.shopping_items_guard_direct()'::regprocedure);
```

Conserver le résultat dans `maison/supabase/staging/backups/pre-0053-prod-<YYYYMMDD>/`.

---

## Apply (hors de ce document)

Fichier : `prepared/0053_shopping_finish_restore_gate_xid8.sql`

- Transaction `BEGIN` / `COMMIT`.
- Échec du bloc `DO` si la table contient des lignes.
- `DROP TABLE` + `CREATE TABLE` avec `xid xid8 PRIMARY KEY` (table vide uniquement).
- `REVOKE ALL` sur `PUBLIC`, `anon`, `authenticated`.

---

## Rollback transactionnel (pendant l'apply)

Si erreur avant `COMMIT` : `ROLLBACK;` — état inchangé.

---

## Rollback après COMMIT réussi (déconseillé)

| Action | Effet |
|--------|--------|
| Recréer `xid bigint` | **Régression 42883** — interdit comme état stable |
| Restaurer guard pre-0052 seul | Cochage OK, branche finish_restore absente |
| DROP finish 0052 complet | Voir `0052_rollback_checklist.md` |

**Forward-fix préféré** : corriger en aval (nouvelle migration), pas retour à `bigint`.

---

## Variante si `shopping_finish_restore_gate` n'est pas vide

Uniquement si des lignes undo ont été insérées avant apply 0053 (Production actuelle : **0**).

```sql
BEGIN;

ALTER TABLE public.shopping_finish_restore_gate
  ALTER COLUMN xid TYPE xid8
  USING (xid::text::xid8);

REVOKE ALL ON TABLE public.shopping_finish_restore_gate FROM PUBLIC, anon, authenticated;

COMMIT;
```

Valider sur staging avec une ligne de test issue d’un `shopping_finish_undo` réel : comparer `xid::text` avec `pg_current_xact_id()::text` au moment de l’insert.

---

## Contrôles post-rollback / post-apply

Rejouer `staging/0053_validation_protocol.sql` (sections P1–P6).

Sur iPhone ou staging : cocher une ligne → `POST .../rpc/shopping_items_commit` **≠ 404**, logs sans `42883` sur `shopping_items_guard_direct`.