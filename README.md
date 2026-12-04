# Undercover Wen

Jeu de déduction sociale multijoueur (civils vs imposteurs) conçu pour une soirée Réseaux Wen d'environ 10 personnes, avec Discord à côté pour parler. Les joueurs ouvrent un lien, choisissent un pseudo et un animal autour d'un feu de camp ; l'organisateur pilote la partie.

Règles et décisions : [SPEC.md](SPEC.md) · Avancement : [PROGRESS.md](PROGRESS.md)

## Lancer en local
Prérequis : Node.js ≥ 20.

```bash
npm install
npm run dev        # serveur (3000) + Vite (5173) → ouvre http://localhost:5173
npm test           # tests unitaires + test multijoueur par sockets
npm run typecheck
```

Production (un seul serveur pour le frontend et Socket.IO) :

```bash
npm run build
npm start          # PORT (défaut 3000)
```

`localhost` ne sert qu'à tester seul. Pour jouer à plusieurs, il faut un déploiement public (ci-dessous).

## Déploiement
Il faut un hébergeur Node.js avec **WebSocket** et **une seule instance** (état en mémoire).

**Render, offre gratuite (Blueprint fourni : [render.yaml](render.yaml), un seul Web Service, aucune ressource payante)**
1. Pousser ce dossier sur un dépôt GitHub.
2. Render → New → Blueprint → choisir le dépôt. Build `npm ci --include=dev && npm run build`, start `npm start`, health check `/healthz`.
3. Une fois « Live », ouvrir l'URL `https://….onrender.com`, créer un salon, partager le lien joueur. Le plan gratuit s'endort après inactivité : ouvrir l'URL quelques minutes avant la soirée (et ne pas redéployer pendant la partie : les salons vivent en mémoire).

**Docker (Fly.io, Railway, VPS…)** : un [Dockerfile](Dockerfile) est fourni (`docker build -t undercover-wen . && docker run -p 3000:3000 undercover-wen`). Sur Fly.io : `fly launch` puis `fly scale count 1`.

## Architecture
```
shared/   types partagés (ClientState) et liste des animaux
server/   game.ts   : moteur de jeu pur (règles, phases, votes, victoire) — testé
          views.ts  : état filtré par client (confidentialité)
          index.ts  : Express + Socket.IO, timers d'échéance, salons en mémoire
src/      client React : App (routage/accueil), PlayerView, HostView, ui (camp, feu, chrono), animals (portraits SVG)
tests/    game.test.ts (votes, victoire, ordre, confidentialité), e2e.test.ts (vrais sockets)
```
Protocole : `room:create`, `session:resume` (jetons), `player:join`, `act` (actions validées serveur) ; le serveur répond par des événements `state` propres à chaque client.

## Limites
- Salons **en mémoire** : un redémarrage du serveur les perd ; purge après 12 h d'inactivité. Une seule instance.
- Jetons de reprise dans `localStorage` : changer de navigateur/appareil impose de rouvrir le lien admin privé (hôte) ; un joueur qui perd son jeton ne peut pas reprendre sa place.
- Pas de rejoindre en cours de partie, pas de pause des chronos, 20 animaux max.
- Pas d'anti-triche contre des joueurs qui se montrent leur écran ; les mots sont échangés sur Discord à vos risques.
- Aucun tracking ni service externe.
