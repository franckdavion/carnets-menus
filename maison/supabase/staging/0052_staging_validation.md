# Validation staging — Snapshot Courses `0052`

**Statut worktree :** B1–B4 implémentés, tests Node OK.  
**Ce document :** préparation uniquement — **rien appliqué** tant que les conditions finales ne sont pas remplies.

---

## Conditions pour autoriser la validation staging

| # | Condition | Vérification |
|---|-----------|--------------|
| C1 | Projet Supabase **staging** distinct de Production | Dashboard / ref projet |
| C2 | `0047_cloud_first_protocol.sql` **déjà appliqué** sur staging | Phase 0.1–0.3 du protocole SQL |
| C3 | Trigger `shopping_items_guard_direct` **actif** (`tgenabled = 'O'`) | Phase 0.2 |
| C4 | Table `shopping_commit_gate` présente | Phase 0.3 |
| C5 | Colonnes `households.shopping_rev`, `shopping_items.unit` | Phase 0.4 |
| C6 | Foyer de test **dédié** (nom `[STAGING-0052]…`), pas le foyer réel | Phase 1 |
| C7 | `shopHold = true` sur le user_state du carnet_user du foyer test | Phase 0.5 |
| C8 | Assets JS staging déployés **après** GO séparé (`app.js` / `courses.js` `?v=20261202-b1b4`) | Checklist déploiement |
| C9 | Deux comptes `authenticated` (A membre foyer test, B autre foyer) | JWT tests |
| C10 | Rollback plan lu et accepté ; R1–R5 archivés dans `backups/pre-0052-*` | `0052_rollback_checklist.md` |

**Interdit avant C1–C10 :** appliquer `0052` sur Production, Preview prod, ou foyer `cluqleqbbidozpioekog`.

---

## 1. Ordre des migrations et dépendances

### Ordre logique (ne pas modifier les fichiers historiques)

| Ordre | Fichier | Rapport à 0052 |
|-------|---------|----------------|
| Base | `migrations/0001_foyer.sql` | `shopping_items`, `is_member`, RLS courses |
| Requis | `prepared/0047_cloud_first_protocol.sql` | `shopping_items_commit`, **guard**, `shopping_commit_gate`, `shopHold` |
| Optionnel | `0048` / `0049` / `0050` / `0051` | Pas de conflit schéma avec 0052 si déjà en prod/staging |
| **Cible** | `prepared/0052_shopping_finish_snapshot.sql` | Snapshots + **remplace** `shopping_items_guard_direct`, **remplace** `shopping_item_key` / `shopping_items_rows` |

### Objets créés / remplacés par 0052

- **Crée :** `shopping_finish_restore_gate`, `shopping_finish_snapshots`, index `household_created` + `household_open` (`WHERE restored_at IS NULL`).
- **Remplace :** `shopping_items_guard_direct()`, `shopping_item_key()`, `shopping_items_rows(uuid)`.
- **Ajoute :** `shopping_items.unit` (IF NOT EXISTS).
- **Inchangé :** `shopping_items_commit` (5 arguments), politiques RLS `shopping_items`, `shopping_items_commit` interne.

### Droits (état cible après 0052)

| Objet | authenticated |
|--------|----------------|
| `shopping_finish_snapshots` | `SELECT` seulement (RLS `is_member`) |
| `shopping_finish_restore_gate` | **aucun** |
| `shopping_finish_begin / active / undo` | `EXECUTE` |
| `shopping_items_rows(uuid)` | **REVOKE EXECUTE** (appel interne DEFINER uniquement) |

### RLS / SECURITY DEFINER

- Snapshots : pas d’INSERT client ; écriture via RPC owner.
- RPC : contrôle `auth.uid()` + `is_member(p_household)` ; undo lie `finish_token` **et** `household_id`.
- `shopping_items_rows` : DEFINER — ne doit pas être callable par `authenticated` (vérif phase 2.3).

### Rollback (staging)

**Rollback partiel possible sans drop données métier :**

1. Restaurer **corps** de `shopping_items_guard_direct` depuis une copie pre-0052 (export `pg_get_functiondef` avant apply).
2. Restaurer `shopping_item_key` / `shopping_items_rows` depuis pre-0052.
3. `DROP FUNCTION` les 3 RPC finish ; `DROP TABLE` snapshots + restore_gate (si plus de snapshots à conserver).

**Non réversible sans perte :** snapshots déjà créés (historique) ; incréments `shopping_rev` dus aux undo.

### Compatibilité données existantes

- `ALTER unit` : safe (DEFAULT `''`).
- Nouvelle table : pas d’impact sur lignes existantes.
- Remplacement guard : **comportement change** uniquement si `shopping_finish_restore_gate` posée dans la même transaction undo (sinon identique à 0047).

---

## 2. Protocole PostgreSQL reproductible

**Fichier scripts :** [`0052_validation_protocol.sql`](./0052_validation_protocol.sql)

### Prérequis techniques

1. Staging branch ou projet clone avec Auth identique (2 users test).
2. Foyer A avec au moins 2 lignes `shopping_items` (clés distinctes), `shopping_rev = R0`.
3. `shopHold = true` vérifié (0.5).
4. Client ou `psql` avec JWT user A pour RPC ; service role pour setup/cleanup.

### Matrice scénarios → résultats attendus

Voir tableau détaillé et modes d’exécution dans [`0052_scenarios_s1_s9.md`](./0052_scenarios_s1_s9.md). Résumé :

| ID | Mode | Résultat attendu |
|----|------|------------------|
| S1 | RPC-A | `begin` ok, `T1`, `R0`, `row_count ≥ 2` |
| S2 | SQL-R + JWT A | `courses_direct_write_refused` |
| S3 | RPC-A commit `removed` puis undo | `inserted ≥ 1`, pas `courses_shop_held` |
| S4 | RPC-A 2× commit puis undo | `partial`, `concurrent_*`, qty concurrente préservée |
| S5 | RPC-A ×2 undo | 2e `idempotent` |
| S6 | **RPC-B** uniquement | `token_not_found` |
| S7 | RPC-A `active` | token = dernier `begin` non restauré |
| S8 | SQL-SR expire puis RPC-A undo | `error: expired` |
| S9 | RPC-A 2× `begin` | `active` = T2 ; T1 toujours undo-able |

### Test B1 explicite (trigger réel)

Après S3, confirmer en logs PG qu’aucune erreur `courses_shop_held` ne remonte et que la transaction undo a inséré dans `shopping_finish_restore_gate` (visible via trace `xid` en debug si besoin).

---

## 3. Heuristique B2 — `shop_rev > snap.shop_rev + 1`

### Rôle actuel

- **`rev ≤ snap.shop_rev + 1`** : considère que seul le commit « finalisation » a pu modifier les lignes → restauration **qty/unit/aisle/done** autorisée.
- **`rev > snap.shop_rev + 1`** : mode **strict** → tout écart champ ≠ snapshot → conflit, pas d’écrasement.

### Fiabilité

| Situation | Comportement |
|-----------|--------------|
| Finish = 1 commit, undo immédiat | Correct (restaure champs). |
| Finish + 1 commit concurrent sur autre article | Rev +2, **strict sur toutes les lignes qui diffèrent**, y compris celles non touchées par le concurrent | **Faux conflits** possibles sur ligne L1 si finish a changé L1 et concurrent a seulement changé L2. |
| Finish sans bump rev (théorique / panne client) | Restauration permissive — acceptable. |
| Commit sans rapport (ex. favoris ailleurs n’incrémente pas shopping_rev) | N’affecte pas — **bon**. |

**Conclusion :** `shop_rev + 1` protège contre l’écrasement grossier mais **n’isole pas** les articles concernés → faux conflits possibles en multi-commit.

### Alternative recommandée (v2 — post-validation staging, sans affaiblir la protection)

**Option recommandée : `updated_at` sur `shopping_items` + conflit par ligne/champ**

1. Migration additionnelle (nouveau fichier, pas 0047/0052 historiques) :
   - `shopping_items.updated_at timestamptz NOT NULL DEFAULT now()`
   - Trigger `BEFORE UPDATE` : `NEW.updated_at := now()` (sauf appels via même restore gate si besoin).
2. Dans `shopping_finish_undo`, pour chaque champ modifiable :
   - Si `v_cur.updated_at > v_snap.created_at` **et** `v_cur.field IS DISTINCT FROM snap.field` → conflit `concurrent_<field>`.
   - Sinon appliquer snapshot (y compris après finish si `updated_at` non bougé depuis begin, ou finish met à jour `updated_at` uniformément — alors combiner avec **liste de clés touchées**).

**Renforcement optionnel : snapshot des clés touchées par le finish**

- Colonne `finish_touched jsonb` remplie côté serveur lors d’un futur RPC `shopping_finish_apply` (hors scope actuel) **ou** enregistrement client dans `menu_snapshot.meta.touchedKeys`.
- Undo : strict seulement sur les clés ∈ `finish_touched` ou lignes avec `updated_at > created_at`.

**Option sans DDL : hash par ligne dans `shop_rows`**

- Au begin, stocker `content_hash` par entrée jsonb.
- Undo : si hash courant ≠ hash snapshot **et** `updated_at > created_at` → conflit ; inserts manquants inchangés.

**Recommandation pour staging actuel :** valider **0052 tel quel** ; documenter faux conflits S4 bis ; planifier v2 `updated_at` si les tests staging montrent trop de `partial` sur undo légitime.

---

## 4. Parcours UX B4 (à implémenter après validation SQL, avant prod)

| Cas | Comportement actuel | UX proposée |
|-----|---------------------|-------------|
| Snapshot actif unique | `finish_active` → undo | Bouton « Annuler les courses » (inchangé). |
| Token local ≠ actif (`ambiguous_token`) | **Blocage** + message | **Bottom sheet** : titre « Plusieurs sauvegardes » ; carte **Recommandée** = snapshot actif (date, `row_count`) ; bouton primaire « Annuler cette finalisation » (`activeToken`) ; lien secondaire « Autre finalisation… » → liste lectures `shopping_finish_snapshots` (SELECT RLS) avec **confirmation explicite** avant `undo(localToken)` ; **jamais** auto-sélection de l’ancien. |
| Token expiré | `error: expired` | Message + CTA « Voir l’historique des courses » ; si `active` non vide proposer undo sur actif. |
| Deux finalisations successives | Deux lignes snapshots, `active` = la plus récente | Même sheet ; libellé « Finalisation du … » ; annuler une ancienne uniquement via liste + confirmation « Ceci ne restaure pas la plus récente ». |
| Réseau (`active` KO, local périmé) | `no_token` / secours local | Bandeau « Hors ligne » ; pas de message succès cloud. |

**Règle produit :** aucun `useLocalToken` silencieux — seulement après action utilisateur explicite dans la sheet.

*(Worktree : logique `ambiguous_token` déjà côté `mzShopFinishResolveToken` ; UI sheet **non codée** — à faire avant prod utilisateur.)*

---

## 5. Risques résiduels (staging à confirmer)

| Risque | Mitigation staging |
|--------|---------------------|
| Guard 0052 mal ordonné vs 0047 | Export `pg_get_functiondef` avant/après ; test S2/S3 |
| Faux conflits B2 | Scénario S4 ; décision v2 `updated_at` |
| Menu non restauré (iframe) | Test manuel 2 navigateurs + message `cxFinishUndoMessageParts` |
| Snapshots orphelins (begin sans finish) | Politique cleanup staging phase 5 |
| Doublons clés logiques | `begin` retourne `duplicate_keys` — créer foyer test sans doublons |
| EXECUTE `shopping_items_rows` encore granté en prod | Phase 2.3 |

---

## Phase 1 — Création foyers et seed (détail)

**Projet :** Supabase **staging isolé** (vérifier C1 — ref ≠ prod).  
**Jamais** le foyer Production ni `cluqleqbbidozpioekog`.

### Utilisateurs Auth (Dashboard staging)

| Compte | Rôle | Membership |
|--------|------|------------|
| `staging-0052-user-a@…` | **User A** | Membre **uniquement** de `[STAGING-0052] Foyer A` |
| `staging-0052-user-b@…` | **User B** | Membre **uniquement** de `[STAGING-0052] Foyer B` |

### Foyers

1. **JWT A** → RPC `create_household('Foyer A', 'Testeur A')` → `HH_A`.
2. Renommer : `UPDATE households SET name = '[STAGING-0052] Foyer A' WHERE id = HH_A` (service role si besoin).
3. **JWT B** → créer foyer B idem → `HH_B`, nom `[STAGING-0052] Foyer B`.
4. Vérifier `household_members` : A ∉ B, B ∉ A.

### `shopHold` (foyer A)

Sur `user_state` du `carnet_user` de `HH_A` : `(menu->'menu'->>'shopHold')::boolean = true` (comme prod cloud-first).  
Contrôle : requête phase 0.5 — **bloquant** pour S2/S3.

### Données initiales (S1–S9)

| Clé logique | name | source | done | Usage scénario |
|-------------|------|--------|------|----------------|
| `carnet:staging-pommes` | Pommes | carnet:staging-pommes | false | S4 modif done/qty |
| `x:farine` | Farine | x:farine | false | S3 suppression `removed` |

Insertion **uniquement** via `shopping_items_commit` (5 args) en **RPC-A**. Noter `R0 = shopping_rev` et les `id` des lignes dans le registre UUID.

### Registre à remplir

Copier [`0052_staging_uuid_ledger.template.md`](./0052_staging_uuid_ledger.template.md) → `0052_staging_uuid_ledger.md` (local, hors prod) avec tous les UUID.

---

## Export rollback (phase R)

| Fichier | Rôle |
|---------|------|
| `0052_rollback_export.sql` | Requêtes **lecture** export définitions + grants |
| `0052_rollback_checklist.md` | R1–R5 avant apply ; procédure restauration |
| `staging/backups/pre-0052-<date>/` | Emplacement des copies |

**Règle :** si `shopping_items_rows` ou `shopping_item_key` absents en 0.1, **ne pas** appliquer 0052 — compléter 0047 d’abord.

---

## Scénarios S1–S9

Détail opérationnel (SQL Editor vs RPC-A vs RPC-B vs service role) : [`0052_scenarios_s1_s9.md`](./0052_scenarios_s1_s9.md).

---

## Phase 5 — Sécurité nettoyage

- Bloc **commenté** dans `0052_validation_protocol.sql` — décommenter manuellement.
- **Double garde :** `name LIKE '[STAGING-0052]%'` **et** `id IN (HH_A, HH_B)` issus du registre.
- Sélecteur de contrôle doit retourner **exactement** les foyers attendus avant `DELETE`.
- Aucun `DELETE` global, aucun `TRUNCATE`, aucune politique RLS modifiée.

---

## 6. Livrables worktree (préparation)

| Fichier | Rôle |
|---------|------|
| `maison/supabase/prepared/0052_shopping_finish_snapshot.sql` | Migration à appliquer **sur staging après GO** |
| `maison/supabase/staging/0052_validation_protocol.sql` | Phases 0–5, ordre, pointeurs |
| `maison/supabase/staging/0052_scenarios_s1_s9.md` | S1–S9 exécutables |
| `maison/supabase/staging/0052_rollback_export.sql` | Export pré-0052 |
| `maison/supabase/staging/0052_rollback_checklist.md` | GO rollback / restauration |
| `maison/supabase/staging/0052_staging_uuid_ledger.template.md` | Registre UUID à compléter |
| `maison/supabase/staging/backups/README.md` | Dépôt local des exports |
| Ce `0052_staging_validation.md` | Checklist et critères GO |

### Tests Node (déjà verts — non substituts PG)

```bash
node maison/tests/shop-finish-b1-b4.test.mjs
node maison/tests/shop-finish-server.test.mjs
```

---

## 7. Décision GO validation staging

**Autoriser l’application de `0052` sur staging lorsque :**

1. C1–C10 validées par Franck.  
2. Export sauvegarde fonctions pre-0052 effectué sur staging.  
3. Protocole phases 0–2 exécuté avec résultats conformes au tableau S1–S9.  
4. Aucun test sur foyer Production.

**Ne pas promouvoir Production** tant que : S3 (B1 trigger), S4 (conflits), test manuel B3 deux appareils, et décision UX B4 (au minimum sheet `ambiguous_token`) ne sont pas acceptés.

---

*Aucune migration appliquée, aucune écriture Supabase réelle, aucun déploiement dans le cadre de cette préparation.*