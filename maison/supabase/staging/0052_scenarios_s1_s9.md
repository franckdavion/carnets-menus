# Scénarios S1–S9 — correspondance opérations

**Légende**

| Mode | Outil | Rôle |
|------|--------|------|
| **SQL-R** | SQL Editor | Lecture seule (`SELECT` inventaire) |
| **SQL-SR** | SQL Editor service role / postgres | Setup, S8, phase 5 |
| **RPC-A** | Client + JWT **user A** | `begin`, `commit`, `undo` foyer A, `active` |
| **RPC-B** | Client + JWT **user B** | S6 uniquement |

Remplacer `HH_A`, `T1`, `R0` par le registre [`0052_staging_uuid_ledger.template.md`](./0052_staging_uuid_ledger.template.md).

---

## S1 — Snapshot `begin`

| Étape | Mode | Action |
|-------|------|--------|
| 1 | RPC-A | `shopping_finish_begin(HH_A, {"checked":{}, "extras":[], "trips":[]})` |
| Attendu | | `{ ok: true, finish_token: T1, shop_rev: R0, row_count >= 2 }` |
| Noter | | `T1`, `R0` dans le registre UUID |

---

## S2 — INSERT REST interdit

| Étape | Mode | Action |
|-------|------|--------|
| 1 | SQL-R **avec session JWT A** (pas service role anonyme) | Exécuter : |

```sql
INSERT INTO public.shopping_items (household_id, name, qty, unit, aisle, done, source)
VALUES ('HH_A'::uuid, 'DirectInterdit', '', '', 'Divers', false, 'x');
```

| Attendu | | Erreur SQL `courses_direct_write_refused` (code `42501`) — **aucune ligne** insérée |
| Si succès | | **ÉCHEC test** — trigger/guard absent ou mauvais rôle |

---

## S3 — Ligne supprimée puis undo

| Étape | Mode | Action |
|-------|------|--------|
| 0 | | Prérequis : S1 fait, `T1`, `R0` notés |
| 1 | RPC-A | `shopping_items_commit` avec **5 arguments** — suppression explicite |
| 2 | RPC-A | `shopping_finish_undo(HH_A, T1)` |

### Commit de suppression (exemple pour clé `x:farine`)

`p_expected_rev` = rev courante lue sur `households.shopping_rev` pour `HH_A`.

```json
{
  "p_household": "HH_A",
  "p_expected_rev": "R0",
  "p_base": {
    "x:farine": {
      "id": "<id farine>",
      "name": "Farine",
      "qty": "",
      "unit": "",
      "aisle": "Épicerie",
      "done": false,
      "source": "x:farine"
    }
  },
  "p_next": {
    "x:farine": { "removed": true }
  },
  "p_touched": [{ "key": "x:farine", "fields": ["removed"] }]
}
```

| Attendu commit | | `{ ok: true, shop_rev: R0+1 }`, ligne absente |
| Attendu undo | | `{ ok: true, inserted >= 1 }`, pas d'erreur `courses_shop_held` |
| Vérifier | | Clé `x:farine` dans `rows` retournées |

---

## S4 — Conflit concurrent (strict `shop_rev > snap.shop_rev + 1`)

| Étape | Rev cible | Mode | Action |
|-------|-----------|------|--------|
| 1 | R0 | RPC-A | `begin` → noter `T1`, `shop_rev` snapshot = **Rs = R0** |
| 2 | R0→R0+1 | RPC-A | Commit modifiant **une** ligne (ex. `done: true` sur `x:pommes`) — `p_expected_rev: R0` |
| 3 | R0+1→R0+2 | RPC-A | 2e commit modifiant **qty** sur la **même** ligne (ex. `qty: "2"`) — `p_expected_rev: R0+1` |
| 4 | | RPC-A | `undo(HH_A, T1)` avec rev courante **R0+2**, strict car **R0+2 > Rs+1** (= R0+1) |

| Attendu | | `partial: true`, `conflicts` contenant `concurrent_qty` ou `concurrent_done` |
| Attendu | | Valeur `qty` concurrente (**`2`**) **inchangée** si conflit sur ce champ |

**Note :** si seul 1 commit après begin (rev = R0+1), undo **restaure** les champs (mode non-strict).

---

## S5 — Double undo

| Étape | Mode | Action |
|-------|------|--------|
| 1 | RPC-A | `undo(HH_A, T1)` après nouveau `begin` propre ou scénario dédié |
| 2 | RPC-A | `undo(HH_A, T1)` immédiatement |

| Attendu 1er | | `ok: true`, pas `idempotent` |
| Attendu 2e | | `ok: true`, `idempotent: true` |

---

## S6 — Token autre foyer (JWT B)

| Étape | Mode | Action |
|-------|------|--------|
| 1 | RPC-B | `shopping_finish_undo(HH_B, T1)` où `T1` a été créé pour **HH_A** |

| Attendu | | `{ ok: false, error: "token_not_found" }` |
| Interdit | | `SELECT shopping_finish_undo(...)` dans SQL Editor sans JWT B |

---

## S7 — `finish_active`

| Étape | Mode | Action |
|-------|------|--------|
| 1 | RPC-A | `shopping_finish_active(HH_A)` avec un snapshot non restauré, non expiré |

| Attendu | | `finish_token` = token le plus récent (`created_at` max) parmi non restaurés |

---

## S8 — Expiration

| Étape | Mode | Action |
|-------|------|--------|
| 1 | SQL-SR | `UPDATE public.shopping_finish_snapshots SET expires_at = now() - interval '1 hour' WHERE finish_token = 'T1'::uuid AND household_id = 'HH_A'::uuid;` |
| 2 | RPC-A | `undo(HH_A, T1)` |

| Attendu | | `{ ok: false, error: "expired" }` |
| Pourquoi SR | | Pas de policy UPDATE RLS pour `authenticated` sur snapshots |

---

## S9 — Deux `begin` successifs

| Étape | Mode | Action |
|-------|------|--------|
| 1 | RPC-A | `begin` → noter `T1`, ne pas undo |
| 2 | RPC-A | `begin` → noter `T2` |
| 3 | RPC-A | `finish_active(HH_A)` |
| 4 | RPC-A | `undo(HH_A, T1)` puis éventuellement `undo(HH_A, T2)` (tests séparés) |

| Attendu step 3 | | `finish_token` = **T2** (plus récent) |
| Attendu step 4a | | Undo `T1` restaure état snapshot 1 (toujours valide si non restauré) |
| Attendu step 4b | | Undo `T2` après `T1` restauré — selon état données ; documenter `inserted`/`updated` |