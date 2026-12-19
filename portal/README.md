# CMD EXTINCTION ARK — portail indépendant

Ce dossier contient le **site CMD EXTINCTION ARK**, distinct du site **BOT-ARK**.

## Fichiers et démarrage

- `server.ts` : application et pages du portail CMD EXTINCTION ARK (Bun).
- `cmd-ark-complete-theme.css` : thème visuel du portail.
- `cmd-ark-hero-hd.webp` : visuel d'accueil.
- `package.json` : script de lancement du portail.

## Déploiement Railway

- Service : `CMD ARK Portail`
- URL : https://cmd-ark-portail-production.up.railway.app/
- Branche GitHub : `cmd-extinction-ark-web`
- Commande de démarrage configurée : `npx --yes bun portal/server.ts`

**Important :** ne pas utiliser `node src/index.js` ni le tableau de bord situé dans `public/` pour ce portail : ces éléments correspondent à BOT-ARK. Conserver les deux identités et déploiements séparés.

## Accès direct

https://github.com/znationcmd/BOT-ARK/tree/cmd-extinction-ark-web/portal
