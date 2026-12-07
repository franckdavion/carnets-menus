# Registre UUID — validation staging 0052

**Projet Supabase :** `REMPLACER` (ref staging, **pas** `cluqleqbbidozpioekog` ni prod).  
**Date création :** `YYYY-MM-DD`  
**Opérateur :** `nom`

Remplir **sur staging uniquement** après la phase 1. Conserver ce fichier hors du repo prod si besoin.

| Clé | UUID | Notes |
|-----|------|-------|
| `STAGING_HOUSEHOLD_A` | | Nom `[STAGING-0052] Foyer A` |
| `STAGING_HOUSEHOLD_B` | | Nom `[STAGING-0052] Foyer B` (RLS) |
| `STAGING_USER_A` | | Membre de A **uniquement** |
| `STAGING_USER_B` | | Membre de B **uniquement** |
| `STAGING_CARNET_USER_A` | | `households.carnet_user` de A (shopHold) |
| `STAGING_SHOP_REV_A_INITIAL` | | `shopping_rev` après seed (noter R0) |
| `STAGING_FINISH_TOKEN_T1` | | S1/S3 après 1er `begin` |
| `STAGING_FINISH_TOKEN_T2` | | S9 après 2e `begin` |

## Allowlist nettoyage (phase 5)

**Uniquement** les UUID listés ci-dessus si le `SELECT` de contrôle confirme le préfixe `[STAGING-0052]` dans `households.name` :

```text
STAGING_HOUSEHOLD_A = 
STAGING_HOUSEHOLD_B = 
```

Si une case est vide, **ne pas exécuter la phase 5**.