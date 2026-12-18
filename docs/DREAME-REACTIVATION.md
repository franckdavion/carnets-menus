# Dreame — désactivation / réactivation (Maisonnée)

Projet Supabase prod : `cluqleqbbidozpioekog`.

## Ce qui a été coupé (économie quota Free)

| Couche | Action | Effet |
|--------|--------|--------|
| PWA | `MAISON_DREAME_ENABLED = false` dans `maison/shared-constants.js` | Plus d’UI Dreame, plus d’appels Edge `dreame` depuis le navigateur |
| pg_cron | `cron.unschedule('maisonnee_dreame_auto_wash')` | Plus d’appel automatique à `dreame-auto-wash` toutes les 2 min |

**Non supprimé** : table `household_dreame`, colonne `households.dreame_device_id`, Edge Functions `dreame` et `dreame-auto-wash`, secrets Vault `dreame_auto_project_url` et `dreame_auto_service_key`, code dans `maison/modules.js` et `serveur/supabase/functions/dreame*/`.

Sauvegarde continuité (inventaire cron + code archivé) :

`../_sauvegardes/_BACKUP-supabase-pgdump-carnets-menus-20261218-003429/_COMPLEMENT-continuite-20261218-003934/`

Voir en particulier `CRON-VAULT-INVENTORY.md` et `edge-functions-deployed/dreame-auto-wash/`.

---

## Remettre Dreame dans l’app (pilotage manuel)

1. Dans `maison/shared-constants.js`, passer :

   ```js
   window.MAISON_DREAME_ENABLED = true;
   ```

2. Incrémenter le build (`maison/build.txt`, `MZ_BUILD` / `BUILD` dans `index.html` et `sw.js`, paramètres `?v=` sur au moins `shared-constants.js` et `modules.js`).

3. Publier comme d’habitude : push `main`, puis aligner `pages-publication-20261207` (voir `docs/GITHUB-PAGES-NOTES.md`).

4. Sur l’iPhone : forcer le rechargement PWA si besoin (build / cache service worker).

5. Domotique → **Connexions** → Dreame (ou carte aspirateur) : le compte déjà en base doit se retrouver sans ressaisir le mot de passe, sauf token Dreame expiré côté cloud.

**Sans cron** : le rinçage auto en arrière-plan ne tourne plus ; le robot reste pilotable depuis Maisonnée à la demande et depuis l’app **Dreame Home**.

---

## Remettre le rinçage auto (cron — coûteux en invocations)

Le job d’origine : nom `maisonnee_dreame_auto_wash`, planning `*/2 * * * *`, POST Edge `dreame-auto-wash` avec en-tête `apikey` (clé service lue depuis Vault).

### Vérifications avant de replanifier

Dans le SQL Editor Supabase :

```sql
-- Les secrets Vault doivent exister (noms seulement, pas les valeurs)
SELECT name FROM vault.secrets
WHERE name IN ('dreame_auto_project_url', 'dreame_auto_service_key');

-- Pas de doublon
SELECT jobname FROM cron.job WHERE jobname = 'maisonnee_dreame_auto_wash';
```

La fonction `dreame-auto-wash` doit rester déployée (Dashboard → Edge Functions). Code source : `serveur/supabase/functions/dreame-auto-wash/index.ts` (copie aussi sous `site/supabase/functions/` selon le dépôt actif).

Le cron n’envoie des commandes que si `household_dreame.auto_wash_enabled = true` pour le foyer (réglable dans l’UI Dreame une fois réactivée).

### Replanifier (identique à la prod avant coupure)

```sql
SELECT cron.schedule(
  'maisonnee_dreame_auto_wash',
  '*/2 * * * *',
  $$
  SELECT net.http_post(
    url := (
      SELECT decrypted_secret
      FROM vault.decrypted_secrets
      WHERE name = 'dreame_auto_project_url'
      LIMIT 1
    ) || '/functions/v1/dreame-auto-wash',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (
        SELECT decrypted_secret
        FROM vault.decrypted_secrets
        WHERE name = 'dreame_auto_service_key'
        LIMIT 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
```

### Variante plus légère (recommandée si le quota Edge est serré)

Remplacer la ligne de schedule par par exemple `*/10 * * * *` (toutes les 10 minutes). Ajuster aussi `auto_wash_interval_minutes` dans l’app si besoin.

---

## Recouper Dreame

**App**

```js
window.MAISON_DREAME_ENABLED = false;
```

Puis republier la PWA (build bump).

**Cron**

```sql
SELECT cron.unschedule('maisonnee_dreame_auto_wash');
```

Optionnel : dans l’UI Dreame (après réactivation temporaire), désactiver « rinçage automatique », ou en SQL :

```sql
UPDATE public.household_dreame SET auto_wash_enabled = false;
```

---

## Références code

| Élément | Fichier / lieu |
|---------|----------------|
| Interrupteur UI | `maison/shared-constants.js`, garde-fous `maisonDreameOn()` dans `maison/modules.js` |
| API utilisateur | Edge `dreame` → `serveur/supabase/functions/dreame/` |
| Tick cron | Edge `dreame-auto-wash` → POST seule, auth `apikey` service |
| Schéma | `serveur/supabase/migrations/0022_dreame.sql` et migrations `0025`–`0030` |