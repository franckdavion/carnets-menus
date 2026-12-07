# Checklist rollback — avant / après 0052 sur staging

## Emplacement des sauvegardes (dans le worktree ou copie locale)

```
maison/supabase/staging/backups/pre-0052-<YYYYMMDD>/
├── pre-0052-shopping_items_guard_direct.sql
├── pre-0052-shopping_item_key.sql
├── pre-0052-shopping_items_rows.sql
├── pre-0052-routine_privileges.tsv
├── pre-0052-shopping_items_triggers.txt
└── pre-0052-fingerprints.txt   (sortie E4)
```

**Source :** exécuter `0052_rollback_export.sql` sur **staging**, copier les résultats.  
**Ne pas** compléter ces fichiers avec le contenu du dépôt : `shopping_item_key` / `shopping_items_rows` ne sont **pas** versionnés pré-0052.

## GO / NO-GO avant application de 0052

| # | Contrôle | Bloquant si échec |
|---|----------|-------------------|
| R1 | Les 3 `pg_get_functiondef` non NULL | Oui |
| R2 | Fichiers sauvegardés sur disque (5+1) | Oui |
| R3 | Empreintes MD5 notées dans `pre-0052-fingerprints.txt` | Oui |
| R4 | Privilèges archivés (notamment `shopping_items_rows`, `shopping_item_key`) | Oui |
| R5 | Trigger `shopping_items` documenté | Oui |

## Procédure de rollback (staging)

1. `DROP FUNCTION` les 3 RPC `shopping_finish_*` (si présentes).
2. `DROP TABLE` `shopping_finish_snapshots`, `shopping_finish_restore_gate` (si plus de données à garder).
3. Exécuter **dans l'ordre** le contenu des fichiers :
   - `pre-0052-shopping_item_key.sql`
   - `pre-0052-shopping_items_rows.sql`
   - `pre-0052-shopping_items_guard_direct.sql`
4. Réappliquer les `GRANT` / `REVOKE` depuis `pre-0052-routine_privileges.tsv` (script manuel selon grants réels).
5. Vérifier : `SELECT md5(pg_get_functiondef(...))` = empreintes R3.
6. Rejouer S2 (insert direct refusé) pour confirmer comportement 0047.

**Un DROP seul des objets 0052 ne constitue pas un rollback.**