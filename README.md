# Undercover Wen

Jeu de déduction sociale multijoueur dans le navigateur, inspiré d'Undercover : des **civils** et des **imposteurs** reçoivent des mots proches ; chacun donne un indice, puis le groupe débat et vote. L'application gère les rôles, les mots secrets, l'ordre de passage, les choix secrets des imposteurs, les votes et les chronos. Les indices et le débat se font à l'oral ou sur Discord.

Il a été écrit pour une soirée entre amis (la communauté « Réseaux Wen ») : un organisateur crée un salon, partage un lien, chacun choisit un pseudo et un animal autour d'un feu de camp. Il a été utilisé lors d'une soirée de 10 à 15 participants. Ce n'est pas un produit : c'est un petit projet de jeu temps réel, volontairement simple à héberger.

**Démo :** https://undercover-wen.onrender.com

<p>
  <img src="docs/screenshots/partie-pc.webp" alt="Écran de partie sur ordinateur : camp autour du feu, joueur actif, carnet d'indices" width="620">
  <img src="docs/screenshots/carte-telephone.webp" alt="Carte secrète d'un imposteur sur téléphone, avec son mot et ses coéquipiers" width="190">
</p>

_Captures réelles de l'application locale, avec des pseudos de test._

## Démarrage

Prérequis : **Node.js 24** (LTS ; version indiquée dans [.nvmrc](.nvmrc) et `engines`).

```bash
npm ci
npm run dev         # serveur (3000) + Vite (5173) → http://localhost:5173
```

| Commande | Rôle |
| --- | --- |
| `npm test` | Tests du moteur de jeu (unitaires) et parcours multijoueur avec de vrais sockets |
| `npm run lint` | Lint (Biome) |
| `npm run format:check` | Contrôle du formatage (`npm run format` pour corriger) |
| `npm run typecheck` | Vérification TypeScript |
| `npm run build` | Frontend (Vite → `dist/`) et serveur (esbuild → `dist-server/`) |
| `npm run check` | Tout ce qui précède, comme la CI |

Production : un seul processus sert le frontend statique et Socket.IO.

```bash
npm run build
npm start           # écoute sur PORT (3000 par défaut)
```

`localhost` ne permet de jouer que seul ; pour jouer à plusieurs il faut un déploiement public.

## Architecture

```
shared/   types partagés (ClientState, actions, capacité MAX_PLAYERS) et catalogue des 25 animaux
server/   game.ts   moteur de jeu pur : règles, phases, votes, victoire (aucune dépendance réseau)
          views.ts  construit l'état filtré propre à chaque client (confidentialité)
          index.ts  Express + Socket.IO : salons en mémoire, échéances, diffusion des états
src/      client React : App (routage), Lobby, PlayerView, HostView,
          camp (camp et placement des sièges), clues (indices et carnet), SecretCard (carte privée),
          ui (composants communs), animals (avatars WebP), socket (connexion et reprise),
          brand (logo Wen), theme (réglage d'événement « Noël au camp »)
tests/    game.test.ts (règles), e2e.test.ts (serveur réel + sockets), camp-summary.test.ts
docs/     SPEC.md (règles et décisions), PROGRESS.md (historique), captures du README
```

**Temps réel.** Le client émet `room:create`, `room:check`, `session:resume`, `player:join`, `player:leave` et `act` (une action de jeu, avec acquittement). Après chaque changement, le serveur envoie à **chaque** client un événement `state` calculé pour lui seul. Les chronos (débrief, vote, tour d'indice…) sont des échéances horodatées côté serveur ; le client ne fait qu'afficher le décompte, recalé sur l'horloge du serveur.

**Autorité du serveur et confidentialité.** Toute action est validée par le serveur (phase, droits, cible, partie courante) ; le client n'a aucun pouvoir de décision. Les rôles sont tirés avec `node:crypto`. `server/views.ts` est l'unique endroit qui décide ce qui quitte le serveur : un civil ne reçoit jamais le mot des imposteurs, un joueur ne voit son rôle et son mot qu'une fois la distribution terminée, les coéquipiers ne sont envoyés qu'aux imposteurs, le chat privé des imposteurs n'est transmis qu'aux imposteurs vivants tant qu'ils sont au moins deux, et les rôles de tous ne sont visibles que de l'organisateur (les autres voient uniquement les rôles révélés par un vote ou en fin de partie). Les tests vérifient ces fuites sur le fil, pas seulement dans l'interface.

**Identité et reprise.** Il n'y a pas de compte. Le joueur reçoit un jeton secret conservé dans le `localStorage` ; l'organisateur utilise un lien admin privé. Une déconnexion n'élimine personne : l'actualisation ou la reconnexion reprend la même place.

## Choix techniques et compromis

- **État en mémoire, une seule instance.** Aucune base de données ni file de messages : le moteur est une classe TypeScript pure, facile à tester, et l'hébergement tient dans un seul service. Le prix : pas de montée en charge horizontale et aucune persistance.
- **Moteur séparé du transport.** `game.ts` ne connaît ni Socket.IO ni l'horloge réelle (horloge et aléa injectables), ce qui permet de tester finement les cas de chrono et de concurrence avec une horloge simulée.
- **Un seul serveur** pour le frontend et les WebSockets : pas de CORS, un seul déploiement.
- **Aucun tracking** ni service externe ; pas de police ni de script tiers.
- **Formatage et lint avec Biome** (un seul outil, sans dépendance à la version de TypeScript du projet).

## Déploiement

Il faut un hébergeur Node.js qui accepte les **WebSockets** et ne lance **qu'une seule instance**.

**Render, offre gratuite.** [render.yaml](render.yaml) décrit un unique Web Service (build `npm ci --include=dev && npm run build`, démarrage `npm start`, health check `/healthz`, Node 24). Render → New → Blueprint → choisir le dépôt. Ouvrir l'URL quelques minutes avant la soirée (l'offre gratuite s'endort après inactivité) et ne pas redéployer pendant une partie.

**Docker.** `docker build -t undercover-wen . && docker run -p 3000:3000 undercover-wen` (image `node:24-alpine`). Sur Fly.io : `fly launch` puis `fly scale count 1`.

## Limites

- **Mémoire** : un redémarrage ou un redéploiement du serveur efface tous les salons et les parties en cours ; les salons inactifs sont purgés après 12 h.
- **Instance unique** : l'état n'est pas partagé entre instances ; ne pas en lancer plusieurs.
- **Reprise par jeton** : le jeton est dans le navigateur. Changer de navigateur ou d'appareil impose de rouvrir le lien admin (organisateur) ; un joueur qui perd son jeton ne peut pas reprendre sa place.
- **Hébergement gratuit** : mise en veille après inactivité, premier chargement lent, aucune garantie de disponibilité.
- Pas de rejoindre en cours de partie, pas de pause des chronos, 25 joueurs au maximum.
- Pas d'anti-triche : rien n'empêche des joueurs de se montrer leur écran, ni d'échanger leurs mots en dehors de l'application.
- La sécurité repose sur la confidentialité des liens et des jetons ; il n'y a ni limitation de débit ni audit de sécurité indépendant.
- Mesuré seulement en usage réel : une soirée de 10 à 15 participants. Aucun test de charge n'a été fait.

## Documentation

- [docs/SPEC.md](docs/SPEC.md) : règles, parcours et décisions détaillées.
- [docs/PROGRESS.md](docs/PROGRESS.md) : historique des itérations, vérifications effectuées, points restants.

## Licence

Aucune licence n'a encore été choisie par l'auteur : tous droits réservés par défaut. (Le champ `license` de `package.json` vient de la valeur par défaut de `npm init` et n'exprime pas ce choix.)
