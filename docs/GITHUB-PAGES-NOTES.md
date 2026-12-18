# GitHub Pages — autonomie (sans Vercel)

## Activation (manuelle)

GitHub → Settings → Pages → **en production le site suit la branche `pages-publication-20261207`** (pas seulement `gh-pages`). Après chaque livraison : mettre cette branche au même commit que `main`, puis `git push origin pages-publication-20261207`. Branches de secours possibles : `gh-pages` ou `github-pages-autonomy-20261207`, dossier `/ (root)`.

## Capacitor (`maison/natif/`)

La coquille native pointe encore vers `carnets-menus.vercel.app` dans `capacitor.config.json` et `natif/www/index.html`. Pour une app iOS/Android sur GitHub Pages, mettre l’URL `https://franckdavion.github.io/carnets-menus/maison/` (ou votre domaine) puis reconstruire l’app native.

## Edge Functions Supabase (CORS)

Les fonctions déployées (`import-recipe`, `animal-public`, `dreame`, `google-calendar`, etc.) n’acceptent aujourd’hui que les origines `*.vercel.app` dans leur code **déployé**. Tant qu’aucun redéploiement Edge n’ajoute `https://franckdavion.github.io`, les appels navigateur depuis GitHub Pages vers `/functions/v1/*` peuvent échouer en CORS.

L’API Supabase directe (Auth, PostgREST, Realtime, Storage via `supabase-js`) n’utilise pas ces en-têtes et reste utilisable depuis GitHub Pages.

## Import recette anonyme par URL

Sur GitHub Pages (hors Vercel) : tentative via le parseur client `maison/supabase/functions/import-recipe/parse.js` (soumis au CORS des sites de recettes). Sinon connexion compte (Edge) ou collage de texte.

## Liens médaille `/a/<token>`

`404.html` à la racine du dépôt redirige vers `maison/animal.html?token=…` (compatible projet GitHub Pages).