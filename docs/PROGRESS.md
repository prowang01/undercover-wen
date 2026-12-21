# PROGRESS

## Fait
- Moteur de jeu serveur complet (lobby, mots, indices, victime, débrief, vote + second tour, victoire, fin manuelle).
- Confidentialité : état filtré par client ; tests dédiés.
- Reprise après actualisation/déconnexion (jetons joueur et admin) ; aucune élimination automatique des déconnectés.
- Chronos sur échéance serveur (débrief 3 min, vote 15 s).
- Client React : accueil, choix pseudo/animal, vue joueur (carte secrète refermable), vue organisateur, camp illustré avec feu animé, 20 avatars d'animaux (d'abord des SVG dessinés dans le code, remplacés ensuite par les WebP du pack « wen-cartoon »), mise en page mobile.
- Tests : 19 unitaires + 1 test multijoueur par sockets (vrai serveur) — passent. Vérif navigateur headless : parcours complet PC (hôte) + mobile 375 px, aucun défilement horizontal, rechargement mobile OK.
- Préparation déploiement : Dockerfile, render.yaml, /healthz.

## Itération « parcours avant lancement »
- Accueil (présentation + 2 boutons), page de création (capacité + imposteurs), rejoindre par lien ou par code, salon d'attente partagé organisateur/joueur, « Options organisateur », capacité vérifiée serveur, départ volontaire, raison de blocage du lancement.
- Tests : 27 (dont parcours création / code / salon plein / droits / lancement anticipé).

## Itération « rounds et indices »
- Phase de découverte de 10 s (carte privée auto-ouverte, chrono serveur), « Lancer le round », indices pilotés par l'hôte avec joueur actuel et progression, tirage équitable du premier joueur sur toute la partie, rôles + statut sur les cartes de l'organisateur.
- Tests : 32. Les tests bout en bout lancent le serveur avec `UW_DISCOVERY_MS=400` pour ne pas attendre 10 s.

## Itération « victime à l'unanimité »
- Phase de victime de 30 s : unanimité des imposteurs survivants, compteurs n/total, « Valider la cible », tirage au sort à l'échéance sans unanimité, plus d'arbitrage de l'organisateur. 38 tests (cas unanimité, désaccord, absence de vote, imposteur éliminé, validation juste avant l'échéance).

## Itération « rejouer + mélange initial »
- Nouvelle partie / Recommencer dans le même salon (reset serveur complet), animation de mélange unique par partie avec rôles masqués côté client jusqu'à la révélation, son facultatif. 44 tests ; les tests bout en bout utilisent `UW_SHUFFLE_MS=300`.

## Itération « indices confirmés, vote verrouillé, sans son »
- Son supprimé (animation conservée). Indices confirmés par le joueur attendu avec garde anti double-clic. Vote collectif : sélection locale, vote blanc, confirmation verrouillée serveur, badge « a voté », blancs/absences dans les résultats. 54 tests.

## Itération « conditions de victoire »
- Règle unique (imposteurs ≥ civils vivants → imposteurs ; 0 imposteur → civils), vérifiée après l'attaque, après le vote, avant tout nouveau round ; fin automatique et synchronisée ; fin manuelle supprimée ; vote blanc en tête → aucune élimination. 64 tests.

## Itération « lot 1 : indices saisis, historique, limite de tour »
- Saisie de l'indice dans l'app (`submitClue` = enregistrement + fin de tour atomiques), historique public par manche (`clueLog`, repliable, sans secret), numéros de passage conservés jusqu'au vote, tour limité à 2 min côté serveur (expiration → « Aucun indice — temps écoulé », passage organisateur → « Tour passé par l'organisateur »), chronos périmés neutralisés (`tick(armedFor)` + `gameIndex`).
- Tests : 81 (dont 17 nouveaux cas de tour : permissions, validation, doubles envois, concurrence envoi/expiration/passage manuel, reconnexion, ancien chrono après remise à zéro, historique) avec horloge simulée ; e2e avec `UW_TURN_MS=1500`.
- Non fait (hors lot) : interruption de partie, manches « débrief et vote », réutilisation des mots, refonte des indicateurs de connexion/élimination. Vérification navigateur (PC/mobile) non réalisée dans cette session : aucun outil navigateur disponible.

## Itération « lot 2 : interruption et débrief-vote »
- « Terminer la partie » (confirmation, fin `interrupted` sans gagnant, gardée par `gameIndex`) ; manche « Débrief et vote uniquement » entre deux manches (mêmes rôles/mots/éliminations, entrée directe en débrief, vote et victoire existants, historique « aucun indice prévu »).
- Tests : 101 (dont interruption depuis chaque phase, invalidation des chronos, nouvelle partie, lancement unique, débrief→vote par expiration et commande, victoire sans vote additionnel) + 1 parcours sockets. Vérification navigateur non réalisée (aucun outil navigateur).

## Ajustements lot 2
- « Passer le tour de X » : bouton principal pleine largeur (`btn btn-primary big`). « Recommencer la partie » retiré de l'interface : parcours Terminer la partie → fin → Nouvelle partie → salon (remise à zéro serveur conservée, partagée).

## Itération « lot 3 : garder ou changer les mots »
- `reuseWords` (paire relue côté serveur, mêmes transitions que `setWords`), `host.reusableWords` (organisateur seul), choix « Garder / Changer » avec récapitulatif et retour. 112 tests (dont 10 cas ciblés + 1 parcours sockets). Navigateur non vérifié (aucun outil).

## Ajustement lot 3
- « Garder les mêmes mots et lancer » : une seule action serveur, direct aux indices (sans récapitulatif ni découverte) ; « Changer les mots » et la première manche inchangés.

## Itération « lot 4 : statuts éliminé / déconnecté »
- `Animal` : croix (éliminé) et badge ambre (déconnecté) indépendants, libellés accessibles ; appliqués au camp, listes joueurs, salon et tableau organisateur (colonnes Partie / Connexion). Anciens libellé « Vivant·e » et pause ⏸ retirés. 116 tests (présence à tous les clients, quatre combinaisons, reconnexion d'un éliminé, multi-connexions). Affichage PC/mobile non vérifié (aucun outil navigateur) ; « Garder les mêmes mots et lancer » conservé et testé.

## Ajustements lot 4
- Croix rouge désaturée (#D97772), point vert de connexion (remplacé par le badge ambre hors ligne), compteur « n en jeu · m éliminé(s) » au-dessus du camp (`campSummary`, testé). 118 tests.

## Itération « lot 5 : disposition de l'écran de partie » (corrigée)
- `GameLayout` (grille CSS) : bandeau pleine largeur, gauche ~65 % (interaction puis camp), droite ~35 % (historique, anciennes manches et liste Joueurs repliables). Bug de recouvrement : enfants `align-items: start` débordant des pistes plafonnées → `stretch` + `min-height: 0` + défilement par colonne. Carte secrète masquée par défaut (ouverte seulement à la découverte).
- Vérifications visuelles réelles (Chrome headless, serveur local, 20 joueurs dont un déconnecté, pseudo long, historique long) : organisateur à la saisie des mots (20 et 5 joueurs, 1366×768) ; joueur actif à la saisie d'indice (1366×768, 1920×1080, 500 px) ; débrief joueur avec carte ouverte (1366×768) ; fin de vote avec éliminé (1366×768). Aucun recouvrement ni débordement horizontal constaté ; bouton d'envoi et boutons de formulaire accessibles. Non vérifié : 390 px exact (largeur minimale du navigateur headless), barre de vote visible pendant un vote, clavier mobile, redimensionnement avec saisie en cours, écran de fin, camp à 10 joueurs.
- 118 tests, typecheck et build OK.

## Itération « disposition PC/téléphone et carte en modale »
- `GameLayout` refondu : PC en deux colonnes (action compacte + camp à gauche ; profil + carnet à droite, bandeau supprimé), téléphone avec bandeau, onglets Camp / Indices / Joueurs (ouverture automatique de « Joueurs » une fois par phase de choix de cible) et zone d'action en bas. Camp dimensionné sur la boîte réelle (`computeCampLayout(W, H, …)`, sièges à taille décroissante, hauteur propre à chaque pseudo), `RosterGrid` pour le téléphone, nouveau décor en `cover`, ClueForm sur une ligne. « Ma carte » : modale avec dos/face, focus, Échap, réduction d'animations ; carte auto-ouverte (face visible) pendant la découverte.
- Aucune règle ni protocole modifié : 118 tests, typecheck et build OK.
- Vérifié dans Chrome (headless ; 1366×768, 1920×1080, 390×844 ; scripts de pilotage hors dépôt, captures dans `captures-verif/`) : camp à 3, 10 et 20 joueurs (aucun siège coupé ni recouvré, aucun débordement horizontal, bas du camp visible sans défilement sur PC) ; pseudo long ; joueur actif, joueur qui attend, organisateur (indices, mots à 20 joueurs, victime) ; victime, débrief, vote, fin ; quatre combinaisons connexion/élimination ; carte (ouverture, retournement, fermeture par croix/Échap/fond, réouverture au dos, focus, piège Tab, 8 coéquipiers sur 390 px et 844×390) ; redimensionnement avec saisie en cours (texte, chrono et connexion conservés, 0 nouvelle WebSocket) ; sélection conservée entre onglets et mise à jour serveur sans retour forcé ; images manquantes.
- Limites : vrai clavier de téléphone non testé (émulation Chrome seulement, pas de Safari/iOS) ; à l'écran de fin sur PC avec beaucoup de joueurs la colonne gauche peut défiler ; à 20 joueurs sur téléphone les avatars du camp sont petits (≈ 37 px, la sélection se fait dans « Joueurs »).

## Non fait / à faire
- **Déploiement réel** : aucun accès hébergeur dans cet environnement (pas de CLI/identifiants). Étapes dans le README.
- Test avec de vrais joueurs sur téléphones et réseaux variés (à faire avant la soirée).
- Idées : changer d'animal dans le salon, pause des chronos, persistance des salons, sons.

- Finitions : barres de défilement fines (piste transparente, curseur bleu-gris), plus de gouttière forcée ; décor du camp rempli sur toute la largeur de la colonne (plus de plafond de largeur ni de marges), hauteur toujours déterminée par l’espace disponible ; placement des joueurs sur une ellipse adaptée aux dimensions réelles ; colonne du carnet bornée (300–430 px).

## Cartes privées marine
- Intégration du design des cartes (voir SPEC). Vérifié dans Chrome headless : civil, imposteur seul, imposteurs avec coéquipier éliminé, mot de 25 caractères, lapin/cerf, 1366×768, 390×844 et 844×390 ; ouverture, retournement, Échap, réouverture au dos, absence de rôle/mot/coéquipiers au dos. Captures : captures-verif/carte-*.png. Reste à tester : vrai téléphone/iOS, découverte initiale non rejouée visuellement.

## Passe qualité et présentation (branche `chore/quality-pass`)
- **Test instable « garder les mêmes mots » — cause trouvée.** Le test attendait l'état de l'hôte puis lisait aussitôt celui des joueurs ; le serveur envoie un `state` distinct à chaque socket, donc un joueur pouvait encore être en phase « mots » (`word = null`). Reproduit sous charge CPU (3 échecs sur 6), disparu après correction (0 sur 8 dans les mêmes conditions). Le moteur et le serveur n'étaient pas en cause.
- Harnais e2e : port libre choisi à chaque exécution (plus de port fixe), attentes sur l'événement `state` avec délai et message explicites, délai sur chaque acquittement, fermeture de tous les sockets après chaque test (même en échec), serveur lancé par `node --import tsx` (un seul processus, arrêté pour de bon), arrêt immédiat avec sa sortie si le serveur de test ne démarre pas. Les seules pauses restantes (`quiet`) servent à vérifier qu'il ne se passe rien.
- Code : `ui.tsx` découpé en `ui.tsx` (communs), `camp.tsx` (camp et sièges) et `clues.tsx` (indices, carnet) ; la carte privée sort de `PlayerView.tsx` vers `SecretCard.tsx`. Import et sélecteurs CSS inutilisés supprimés, règles dupliquées fusionnées (`.home`, `.tagline`, `.rolechip`), `noUnusedLocals`/`noUnusedParameters` activés. Aucun changement de comportement.
- Outillage : Biome (lint + formatage), scripts `lint`, `format`, `format:check`, `check`, workflow GitHub Actions (`npm ci`, lint, format, typecheck, tests, build). Node 20 (fin de vie le 30/04/2026) remplacé par Node 24 (LTS, support jusqu'au 30/04/2028) dans `.nvmrc`, `engines`, Dockerfile, render.yaml et la CI ; projet validé sous Node 24.23 après `npm ci` sur une copie propre.
- Dépendances : `npm audit` signale 6 avis. **Production** (`npm audit --omit=dev`) : `ws` 8.21.3 imbriqué dans `engine.io-client` (via `socket.io-client`, déclaré dans `dependencies`) — DoS par mémoire (GHSA-37g9-w4hg-h9qr) ; ce paquet n'est jamais importé par le serveur et le bundle navigateur n'embarque pas `ws`, il est installé mais inutilisé à l'exécution. Le `ws` du serveur (8.23.1, via `socket.io`) est corrigé. **Développement uniquement** : `vitest`, `@vitest/mocker`, `tinypool` (traversée de chemin, injection de mock, pollution de prototype) — absents de l'image de production, sans effet sur du code de test de confiance. Rien n'a été forcé : les correctifs demandent vitest 4 (changement majeur) ou une version d'`engine.io-client` qui n'existe pas encore. À réexaminer.
- Documentation : README réécrit, SPEC et PROGRESS déplacés dans `docs/`.
- Ouvert : licence à choisir par l'auteur (`package.json` indique ISC, le README dit « aucune licence choisie », aucun fichier LICENSE).

## Charte Wen, édition « Noël au camp » et 25 joueurs (branche `feat/da-wen-noel`)
- Charte de la maquette V4 : logo Wen à côté du titre (accueil, bandeau bordeaux hors partie), bordeaux, bleu nuit, beige pour les actions (bouton principal, joueur actif), orange brûlé pour les chronos, ornements géométriques dans les coins du camp. Disposition et parcours PC/téléphone inchangés ; rôles, présence, vote et cartes secrètes gardent leurs couleurs et leurs visuels.
- Réglage unique `NOEL_AU_CAMP` (`src/theme.ts`) : décor enneigé et titre « Noël au camp » ; désactivé, retour au camp classique. Les deux décors partagent taille et foyer.
- 25 portraits (`public/assets/wen/animaux/`), cadrage commun dans le médaillon ; anciens avatars conservés dans le dépôt, inutilisés.
- Capacité : `MAX_PLAYERS = 25` dans `shared/types.ts`, indépendante du catalogue (auparavant `ANIMALS.length`). Aucune règle de jeu ne dépendait de 20 : imposteurs (≤ 12 à 25), ordre, victime, votes, chronos, victoire et reprise sont inchangés.
- Placement : à 25 joueurs, un seul départ des anneaux finissait souvent en grille (avatars sur le feu, ex. 953 × 470 pendant le vote en 1366 × 768). Au-delà de 20 joueurs uniquement, deux autres départs sont essayés et la hauteur minimale du camp passe à 500 px à 25 ; jusqu’à 20, rien ne change.
- Tests ajoutés : `capacity.test.ts` (limite, catalogue, IDs, fichiers, 26e refusé), `camp-layout.test.ts` (anneau à 25 aux tailles mesurées), e2e 25 sockets (25 animaux distincts, 26e refusé, reprise salon plein, manche complète jusqu’au résultat du vote). Les tests e2e n’utilisent plus d’IDs d’animaux en dur.
- Vérifié dans Chrome headless (1366 × 768 et 390 × 844, serveur local) : accueil, création (plafond 25), rejoindre, choix parmi 25 animaux, salon plein vu par un 26e, salon organisateur à 25 ; partie à 5 et à 25 joueurs (indices, victime, vote avec sélection sur PC et onglet Joueurs, résultat), carte privée civil et imposteur, thème Noël et thème classique. Aucun recouvrement de sièges, aucun débordement horizontal, aucune image manquante.
- Limites connues : sur PC étroit (camp ≈ 640 px de large) le repli en grille existait déjà à 20 joueurs et reste fréquent de 21 à 25 ; en 1366 × 768 pendant le vote à 25, la colonne gauche défile d’environ 35 px ; un pseudo de 20 caractères se coupe sur plusieurs lignes dans le camp téléphone (comme avant). Captures du README non mises à jour.
- Passe de validation (simulation locale, Chrome headless, 1280 × 752, 390 × 660, 390 × 844) :
  - Écran de fin PC : les résultats prenaient toute la hauteur (à 25 joueurs, 0 px de camp visible chez l’organisateur, « Nouvelle partie » sous le bord). Panneau borné à ~52 % de la hauteur avec défilement interne, bouton « Nouvelle partie » collé en bas : 306 px de camp visibles à 4 joueurs (camp entier), 320 px à 25.
  - Carnet : la dernière manche affichait « en cours » en fin de partie ; elle affiche « terminée » (et « Non joué » pour un passage jamais atteint).
  - Sélection PC : l’anneau dépassait de 7–8 px sur le pseudo ; marge sous le médaillon sélectionné, 0 px de chevauchement mesuré (pseudo de 20 caractères sur deux lignes compris).
  - Barre d’action mobile : pas de défaut reproduit. Elle est dans le flux (`sticky`) : en bas de page, le dernier siège et la dernière carte « Joueurs » ne sont jamais couverts et restent cliquables (4 et 25 joueurs, 660 et 844 px de haut) ; clavier simulé par réduction de la fenêtre (360 et 470 px) : champ et bouton d’envoi visibles. Non testé : vrai clavier iOS/Android.
  - Parcours rejoués : 3 joueurs (choix de la victime par l’imposteur, victoire des imposteurs à 1 contre 1, affichée chez tous) ; 4 joueurs jusqu’au résultat du vote (carte, indices, sélection PC et 390 px, vues joueur et organisateur, deux thèmes) ; 25 joueurs (25 animaux distincts, 26e refusé par le serveur et dans le navigateur, reprise de place salon plein par le code, saisie d’indice et vote aux trois tailles, fin de partie).

## Chat privé des imposteurs (branche `feat/chat-imposteurs`)
- Moteur : `canChat` (rôles révélés, partie en cours, imposteur vivant, ≥ 2 imposteurs vivants) et `sendChat` (texte nettoyé, 200 caractères, 50 messages) ; historique dans l’état du seul joueur autorisé (`views.ts`), vidé à la remise à zéro. Interface : `src/chat.tsx` (bouton, panneau PC, tiroir téléphone), emplacement `chat` de `GameLayout`.
- Tests : `chat.test.ts` (accès, transmission, élimination, fin, limites, 50 messages) et e2e sockets (envoi, refus d’un civil, aucune fuite vers civils/visiteur/organisateur, reconnexion, retrait après élimination au vote, nouvelle partie).
- Vérifié dans Chrome (1280 × 752, 390 × 844, 390 × 660) : bouton absent chez les civils, pastille de non-lus, Entrée et « Envoyer », texte brut, chrono visible et qui tourne dans le tiroir, carnet visible sous le panneau PC, reconnexion par rechargement, Échap et croix, retrait du bouton après l’élimination d’un imposteur.
- Recette UX (simulation locale + Chrome headless, 1280 × 752, 390 × 844, 390 × 660 ; tours de 12 s via `UW_TURN_MS`) : accueil → lancement, partie complète à 9 joueurs (vues organisateur, actif, en attente, imposteurs PC et téléphone, éliminé), tour expiré, passage manuel, envoi au dernier moment, validations simultanées (indice, nuit, dernier vote + clôture), rechargements (indice, vote, chat, organisateur), joueur jamais revenu, manche « changer les mots », débrief seul, « garder les mots », interruption annulée puis confirmée, deuxième partie, rafale de 55 messages, confidentialité des états reçus à chaque phase, 25 joueurs aux trois tailles. Corrigés et rejoués : tiroir du chat qui masquait la saisie d’indice et « Confirmer mon vote » sur téléphone ; choix de l’organisateur hérités de la partie précédente (manche 2 sans « Garder les mêmes mots ») ; animal pris pendant le choix ; « Lancer la partie » à 2–3 écrans sous la liste à 25 joueurs ; pseudo long coupé lettre à lettre dans le profil. Clavier seulement simulé (réduction de la fenêtre).

