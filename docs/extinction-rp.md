# EXTINCTION RP — BOT ARK
Mode optionnel activable par un fondateur ou administrateur Discord dans Dashboard → RP → Configurer la carte. Les cartes suggérées ne sont jamais activées automatiquement. Une clé de carte/serveur unique permet de séparer plusieurs serveurs, même s'ils utilisent la même carte.

Chaque monde dispose d'une monnaie, d'un capital initial, d'une taxe commerciale (0 % par défaut), de métiers et salaires journaliers UTC, de lois et de modules activables indépendamment. Les données RP sont séparées des portefeuilles généraux, du shop, des starters et des récompenses du pass. La désactivation conserve les données.

Les joueurs utilisent le dashboard ou les sous-commandes /rp. Les royaumes, territoires, créatures et plaintes nécessitent un traitement staff. Les chefs de royaume peuvent nommer des citoyens, gardes, conseillers, intendants et diplomates. Les contrats sont publiés par le staff et leur récompense n'est versée qu'après examen de la preuve. Les achats RP déplacent des crédits par un registre transactionnel ; la remise des objets en jeu reste manuelle. Les plaintes et notes de validation ne sont pas publiées aux autres joueurs. NEURIA propose un brouillon d'événement à la demande du staff, qui doit le publier.

## Stockage et limites
La table PostgreSQL ark_rp_worlds utilise une clé composée Discord/carte et un verrou par monde lors des modifications. Aucun fichier Nitrado, rôle Discord, tribu ARK ou jeu n'est modifié automatiquement. Les dossiers représentent une déclaration RP et non une preuve de l'état réel du serveur. L'identité RP est fictive, distincte du compte de jeu vérifié. Chaque monde est limité à 2 000 personnages, 5 000 dossiers et un document d'état de 8 MiB ; les dossiers et transactions ne sont pas supprimés silencieusement. La prochaine évolution pour les communautés très volumineuses est de normaliser les registres et la pagination SQL.

Les API exigent une session du Discord sélectionné, un accès Discord effectif et l'autorisation staff pour les opérations de gestion. Les tests de domaine, d'isolation, de persistance et de rendu sont dans test/rp-worlds.test.js.
