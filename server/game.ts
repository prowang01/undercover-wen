import { randomBytes, randomInt } from 'node:crypto';
import { ANIMAL_IDS } from '../shared/animals';
import {
  CHAT_HISTORY,
  MAX_CHAT_LENGTH,
  MAX_CLUE_LENGTH,
  MAX_PLAYERS,
  type ActionResult,
  type ChatMessage,
  type Announcement,
  type ClueSkip,
  type Phase,
  type Role,
  type RoundClues,
} from '../shared/types';

export const DEBRIEF_MS = 180_000;
export const DEBRIEF_EXTEND_MS = 60_000;
export const VOTE_MS = 15_000;
export const VICTIM_MS = Number(process.env.UW_VICTIM_MS) || 30_000;
/** Découverte privée des cartes (surchargeable pour les tests de bout en bout). */
/** Mise en scène du mélange initial (le serveur a déjà attribué les rôles, une seule fois). */
export const SHUFFLE_MS = Number(process.env.UW_SHUFFLE_MS) || 2800;
export const DISCOVERY_MS = Number(process.env.UW_DISCOVERY_MS) || 10_000;
/** Durée maximale d'un tour d'indice (surchargeable pour les tests de bout en bout). */
export const TURN_MS = Number(process.env.UW_TURN_MS) || 120_000;
export const MIN_PLAYERS = 3;
export const DEFAULT_MAX_PLAYERS = 12;

export interface Player {
  id: string;
  token: string;
  name: string;
  animal: string;
  alive: boolean;
  connected: boolean;
  role: Role | null;
  word: string | null;
  /** Rôle rendu public (élimination par vote). */
  revealed: boolean;
}

export type Rng = (n: number) => number;
const defaultRng: Rng = (n) => randomInt(n);

const ok: ActionResult = { ok: true };
const fail = (error: string): ActionResult => ({ ok: false, error });

export function shuffle<T>(arr: T[], rng: Rng = defaultRng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function makeToken(): string {
  return randomBytes(18).toString('base64url');
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: on neutralise volontairement les caractères de contrôle
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export function cleanText(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  return s.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Majorité relative : renvoie les ids en tête (vide si aucun suffrage). */
export function leaders(tally: Record<string, number>): string[] {
  const entries = Object.entries(tally).filter(([, n]) => n > 0);
  if (entries.length === 0) return [];
  const max = Math.max(...entries.map(([, n]) => n));
  return entries.filter(([, n]) => n === max).map(([id]) => id);
}

export class Game {
  code: string;
  adminToken: string;
  lastActivity: number;
  hostConnected = false;

  phase: Phase = 'lobby';
  round = 0;
  impostorCount = 1;
  maxPlayers = DEFAULT_MAX_PLAYERS;
  players: Player[] = [];

  currentWords: { civil: string; impostor: string } | null = null;
  history: { round: number; civil: string; impostor: string }[] = [];

  deadline: number | null = null;
  order: string[] = [];
  currentIdx = 0;
  turnMs = TURN_MS;
  /** Historique public des indices, par manche (effacé à la remise à zéro). */
  clueLog: RoundClues[] = [];
  lastFirst: string | null = null;
  /** Nombre de fois où chaque joueur a ouvert un round, sur toute la partie. */
  firstCounts = new Map<string, number>();
  /** Faux tant que le mélange initial n'est pas terminé : les rôles ne sont alors envoyés à personne. */
  rolesRevealed = false;
  gameIndex = 0;

  victimPicks = new Map<string, string | null>();
  votes = new Map<string, string | null>();
  voteStage: 1 | 2 = 1;
  candidates: string[] | null = null;

  announcement: Announcement | null = null;
  winner: Role | null = null;
  endReason: 'victory' | 'interrupted' | null = null;
  /** Manche en cours sans indices ni victime : débrief puis vote. */
  debriefOnly = false;
  /** Chat privé des imposteurs de la partie en cours (50 derniers messages, vidé par la remise à zéro). */
  chat: ChatMessage[] = [];
  private chatSeq = 0;
  /** Mots de la manche qui vient de se terminer (réutilisés par un débrief et vote). */
  private lastWords: { civil: string; impostor: string } | null = null;

  constructor(
    code: string,
    private now: () => number = Date.now,
    private rng: Rng = defaultRng,
  ) {
    this.code = code;
    this.adminToken = makeToken();
    this.lastActivity = this.now();
  }

  // ───────── helpers ─────────
  player(id: string | undefined | null): Player | undefined {
    return this.players.find((p) => p.id === id);
  }
  byToken(token: string): Player | undefined {
    return this.players.find((p) => p.token === token);
  }
  alive(): Player[] {
    return this.players.filter((p) => p.alive);
  }
  aliveImpostors(): Player[] {
    return this.alive().filter((p) => p.role === 'impostor');
  }
  aliveCivils(): Player[] {
    return this.alive().filter((p) => p.role === 'civil');
  }
  touch() {
    this.lastActivity = this.now();
  }
  get currentPlayerId(): string | null {
    return this.phase === 'clues' ? (this.order[this.currentIdx] ?? null) : null;
  }

  // ───────── lobby ─────────
  join(nameRaw: string, animal: string): ActionResult & { player?: Player } {
    if (this.phase !== 'lobby') return fail('La partie a déjà commencé.');
    const name = cleanText(nameRaw, 20);
    if (!name) return fail('Pseudo requis.');
    if (this.players.length >= this.maxPlayers) return fail('Ce salon est complet.');
    if (!ANIMAL_IDS.includes(animal)) return fail('Animal inconnu.');
    if (this.players.some((p) => p.animal === animal)) return fail('Cet animal est déjà pris.');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return fail('Ce pseudo est déjà utilisé.');
    const player: Player = {
      id: randomBytes(6).toString('hex'),
      token: makeToken(),
      name,
      animal,
      alive: true,
      connected: true,
      role: null,
      word: null,
      revealed: false,
    };
    this.players.push(player);
    this.touch();
    return { ok: true, player };
  }

  kick(id: string): ActionResult {
    if (this.phase !== 'lobby') return fail('Impossible après le lancement.');
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return fail('Joueur introuvable.');
    this.players.splice(i, 1);
    return ok;
  }

  /** Départ volontaire d'un joueur (salon d'attente uniquement) : libère sa place et son animal. */
  leave(id: string): ActionResult {
    return this.kick(id);
  }

  /** Statut pour qui veut rejoindre. */
  joinStatus(): 'open' | 'full' | 'started' {
    if (this.phase !== 'lobby') return 'started';
    return this.players.length >= this.maxPlayers ? 'full' : 'open';
  }

  /** Plus grand nombre d'imposteurs admis pour un effectif donné (strictement moins que les civils). */
  static maxImpostorsFor(n: number): number {
    return Math.max(0, Math.ceil(n / 2) - 1);
  }

  /** Applique capacité et nombre d'imposteurs ensemble (validation atomique). */
  configure(maxPlayers: number, impostors: number): ActionResult {
    if (this.phase !== 'lobby') return fail('Réglages possibles uniquement avant le lancement.');
    if (!Number.isInteger(maxPlayers) || maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS)
      return fail(`Le nombre maximal de joueurs doit être entre ${MIN_PLAYERS} et ${MAX_PLAYERS}.`);
    if (maxPlayers < this.players.length) return fail(`Capacité inférieure au nombre d’inscrits (${this.players.length}).`);
    if (!Number.isInteger(impostors) || impostors < 1) return fail('Au moins 1 imposteur.');
    const k = Game.maxImpostorsFor(maxPlayers);
    if (impostors > k)
      return fail(
        `Pour ${maxPlayers} joueurs maximum, il faut au plus ${k} imposteur${k > 1 ? 's' : ''} (plus de civils que d’imposteurs).`,
      );
    this.maxPlayers = maxPlayers;
    this.impostorCount = impostors;
    return ok;
  }

  setImpostors(n: number): ActionResult {
    return this.configure(this.maxPlayers, n);
  }

  /** Raison précise pour laquelle le lancement est impossible (null si possible). */
  startIssue(): string | null {
    if (this.phase !== 'lobby') return 'La partie est déjà lancée.';
    const n = this.players.length;
    if (n < MIN_PLAYERS) return `Il faut au moins ${MIN_PLAYERS} joueurs (${n} inscrit${n > 1 ? 's' : ''}).`;
    const k = Game.maxImpostorsFor(n);
    if (this.impostorCount > k)
      return `Avec ${n} joueurs, il faut strictement plus de civils que d’imposteurs : ${k} imposteur${k > 1 ? 's' : ''} maximum (réglé sur ${this.impostorCount}).`;
    return null;
  }

  setConnected(id: string, connected: boolean) {
    const p = this.player(id);
    if (p) p.connected = connected;
  }

  start(): ActionResult {
    if (this.phase !== 'lobby') return fail('Déjà lancée.');
    const issue = this.startIssue();
    if (issue) return fail(issue);
    const shuffled = shuffle(this.players, this.rng);
    shuffled.forEach((p, i) => (p.role = i < this.impostorCount ? 'impostor' : 'civil'));
    this.round = 1;
    this.phase = 'words';
    this.touch();
    return ok;
  }

  // ───────── mots ─────────
  setWords(civilRaw: string, impostorRaw: string): ActionResult {
    if (this.phase !== 'words') return fail('Ce n’est pas le moment de distribuer les mots.');
    if (this.checkVictory()) return fail('La partie est terminée.'); // jamais de nouveau round si la victoire est acquise
    const civil = cleanText(civilRaw, 40);
    const impostor = cleanText(impostorRaw, 40);
    if (!civil || !impostor) return fail('Les deux mots sont requis.');
    if (civil.toLowerCase() === impostor.toLowerCase()) return fail('Les deux mots doivent différer.');
    return this.launchRound(civil, impostor);
  }

  /**
   * « Garder les mêmes mots et lancer » : la paire est relue depuis l'état serveur (jamais depuis le client),
   * mot des civils → civils, mot des imposteurs → imposteurs. Même transition que `setWords`.
   * `expectedRound` écarte une commande périmée ; la garde de phase empêche un double lancement.
   */
  reuseWords(expectedRound?: number): ActionResult {
    if (expectedRound !== undefined && expectedRound !== this.round) return fail('Cette manche n’est plus d’actualité.');
    if (this.phase !== 'words') return fail('Ce n’est pas le moment de distribuer les mots.');
    if (!this.canDebriefOnly()) return fail('Aucune paire de mots à réutiliser.');
    const w = this.lastWords!;
    const r = this.launchRound(w.civil, w.impostor);
    // Une seule action : ordre et historique de manche préparés par launchRound, puis premier tour
    // d'indices et son chrono directement, sans découverte de 10 s (les cartes restent consultables).
    if (r.ok) this.startClues();
    return r;
  }

  /** Paire active de la partie (organisateur uniquement, entre deux manches). */
  reusableWords(): { civil: string; impostor: string } | null {
    return this.canDebriefOnly() ? this.lastWords : null;
  }

  /** Distribution commune aux deux chemins : numéro de manche inchangé, rôles inchangés. */
  private launchRound(civil: string, impostor: string): ActionResult {
    this.currentWords = { civil, impostor };
    this.history.push({ round: this.round, civil, impostor });
    for (const p of this.players) p.word = p.role === 'civil' ? civil : impostor;
    this.announcement = null;
    this.debriefOnly = false;
    this.victimPicks.clear();
    this.votes.clear();
    this.candidates = null;
    this.voteStage = 1;
    this.buildOrder();
    if (!this.rolesRevealed) {
      // Premier round de la partie : mise en scène du mélange, une seule fois.
      this.phase = 'shuffle';
      this.deadline = this.now() + SHUFFLE_MS;
    } else {
      this.phase = 'discovery';
      this.deadline = this.now() + DISCOVERY_MS;
    }
    return ok;
  }

  /**
   * Ordre fixe du round. Premier = survivant ayant le moins ouvert de rounds sur la partie
   * (hors premier du round précédent si un autre survivant existe), tirage au sort en cas d'égalité ;
   * les autres sont mélangés. Les rôles n'interviennent jamais.
   */
  private buildOrder() {
    const ids = this.alive().map((p) => p.id);
    let candidates = ids.filter((id) => id !== this.lastFirst);
    if (candidates.length === 0) candidates = ids;
    const count = (id: string) => this.firstCounts.get(id) ?? 0;
    const min = Math.min(...candidates.map(count));
    const pool = candidates.filter((id) => count(id) === min);
    const first = pool[this.rng(pool.length)];
    this.firstCounts.set(first, count(first) + 1);
    this.order = [
      first,
      ...shuffle(
        ids.filter((id) => id !== first),
        this.rng,
      ),
    ];
    this.currentIdx = 0;
    this.lastFirst = first;
    this.clueLog.push({
      round: this.round,
      debriefOnly: false,
      entries: this.order.map((id) => {
        const p = this.player(id)!;
        return { playerId: id, name: p.name, animal: p.animal, clue: null, skip: null };
      }),
    });
  }

  // ───────── indices ─────────
  /** Journal de la manche en cours (null hors manche). */
  private currentLog(): RoundClues | undefined {
    return this.clueLog[this.clueLog.length - 1];
  }

  /**
   * Unique point de fin de tour : enregistre l'indice ou le motif de passage, avance d'un seul cran
   * et relance les deux minutes du joueur suivant. Après le dernier passage, la phase reste ouverte
   * (currentIdx = nombre de joueurs, plus de chrono) : seul l'organisateur ouvre le choix des imposteurs.
   */
  private endTurn(clue: string | null, skip: ClueSkip | null) {
    const entry = this.currentLog()?.entries[this.currentIdx];
    if (this.phase !== 'clues' || !entry) return;
    entry.clue = clue;
    entry.skip = skip;
    this.currentIdx++;
    this.deadline = this.currentIdx < this.order.length ? this.now() + this.turnMs : null;
  }

  /** Début de la phase d'indices : premier tour, deux minutes. */
  private startClues() {
    this.phase = 'clues';
    this.currentIdx = 0;
    this.deadline = this.order.length > 0 ? this.now() + this.turnMs : null;
  }

  /**
   * L'organisateur passe le tour du joueur actif (« Tour passé par l'organisateur »),
   * ou, une fois tous les passages terminés, ouvre le choix des imposteurs.
   * `expectedIdx` : indice vu par l'appelant ; s'il est périmé (déjà avancé par un envoi,
   * une expiration ou un autre clic), l'appel est sans effet — jamais deux joueurs sautés.
   */
  nextPlayer(expectedIdx?: number): ActionResult {
    if (this.phase !== 'clues') return fail('Pas en phase d’indices.');
    if (expectedIdx !== undefined && expectedIdx !== this.currentIdx) return ok;
    if (this.currentIdx < this.order.length) this.endTurn(null, 'host');
    else {
      this.phase = 'victim';
      this.victimPicks.clear();
      this.deadline = this.now() + VICTIM_MS;
    }
    return ok;
  }

  /**
   * Le joueur vivant dont c'est le tour envoie son indice : enregistrement + fin de tour en une action.
   * `expectedIdx` rattache la requête à un tour précis : une ancienne requête ou un double envoi est refusé
   * sans rien écrire.
   */
  submitClue(playerId: string, expectedIdx: number, textRaw: unknown): ActionResult {
    if (this.phase !== 'clues') return fail('Ce n’est pas la phase des indices.');
    if (!Number.isInteger(expectedIdx) || expectedIdx !== this.currentIdx || this.currentIdx >= this.order.length)
      return fail('Ce tour est déjà terminé.');
    const p = this.player(playerId);
    if (!p?.alive || this.order[this.currentIdx] !== playerId) return fail('Ce n’est pas ton tour.');
    if (this.deadline !== null && this.now() >= this.deadline) return fail('Le temps est écoulé pour ce tour.');
    if (typeof textRaw !== 'string') return fail('Indice invalide.');
    const text = cleanText(textRaw, 10_000);
    if (!text) return fail('Écris ton indice avant de l’envoyer.');
    if ([...text].length > MAX_CLUE_LENGTH) return fail(`Indice trop long (${MAX_CLUE_LENGTH} caractères maximum).`);
    this.endTurn(text, null);
    return ok;
  }

  // ───────── choix de la victime (unanimité des imposteurs vivants) ─────────
  pickVictim(playerId: string, targetId: string | null): ActionResult {
    if (this.phase !== 'victim') return fail('Pas en phase de choix de victime.');
    if (this.deadline !== null && this.now() >= this.deadline) return fail('Le temps est écoulé.');
    const p = this.player(playerId);
    if (!p?.alive || p.role !== 'impostor') return fail('Action réservée aux imposteurs vivants.');
    if (targetId !== null) {
      const t = this.player(targetId);
      if (!t?.alive || t.role !== 'civil') return fail('Cible invalide : un civil vivant est requis.');
    }
    this.victimPicks.set(playerId, targetId);
    return ok;
  }

  /** Sélections reçues par cible, comptées parmi les imposteurs survivants uniquement. */
  victimTally(): Record<string, number> {
    const tally: Record<string, number> = {};
    for (const imp of this.aliveImpostors()) {
      const target = this.victimPicks.get(imp.id);
      if (target) tally[target] = (tally[target] ?? 0) + 1;
    }
    return tally;
  }

  /** Cible choisie par TOUS les imposteurs survivants, sinon null. */
  unanimousTarget(): string | null {
    const total = this.aliveImpostors().length;
    if (total === 0) return null;
    const hit = Object.entries(this.victimTally()).find(([, n]) => n === total);
    return hit ? hit[0] : null;
  }

  /** Validation anticipée par un imposteur survivant, uniquement si une cible fait l'unanimité. */
  confirmVictim(playerId: string): ActionResult {
    if (this.phase !== 'victim') return fail('Pas en phase de choix de victime.');
    if (this.deadline !== null && this.now() >= this.deadline) return fail('Le temps est écoulé.');
    const p = this.player(playerId);
    if (!p?.alive || p.role !== 'impostor') return fail('Action réservée aux imposteurs vivants.');
    const target = this.unanimousTarget();
    if (!target) return fail('Aucune cible ne fait l’unanimité.');
    this.eliminateVictim(target);
    return ok;
  }

  /** Échéance : unanimité sinon tirage uniforme parmi les civils vivants. */
  private resolveVictimOnExpiry() {
    const target = this.unanimousTarget();
    if (target) return this.eliminateVictim(target);
    const civils = this.aliveCivils();
    this.eliminateVictim(civils[this.rng(civils.length)].id);
  }

  /** Unique point de résolution : la garde de phase garantit une seule exécution. */
  private eliminateVictim(victimId: string) {
    if (this.phase !== 'victim') return;
    this.player(victimId)!.alive = false; // rôle non révélé
    this.announcement = { kind: 'victim', round: this.round, victimId };
    this.victimPicks.clear();
    this.deadline = null;
    if (!this.checkVictory()) {
      this.phase = 'debrief';
      this.deadline = this.now() + DEBRIEF_MS;
    }
  }

  // ───────── débrief ─────────
  extendDebrief(): ActionResult {
    if (this.phase !== 'debrief' || this.deadline === null) return fail('Pas en débrief.');
    this.deadline = Math.max(this.deadline, this.now()) + DEBRIEF_EXTEND_MS;
    return ok;
  }
  skipDebrief(): ActionResult {
    if (this.phase !== 'debrief') return fail('Pas en débrief.');
    this.startVote();
    return ok;
  }

  // ───────── vote ─────────
  private startVote() {
    this.phase = 'vote';
    this.voteStage = 1;
    this.candidates = null;
    this.votes.clear();
    this.deadline = this.now() + VOTE_MS;
  }

  vote(playerId: string, targetId: string | null): ActionResult {
    if (this.phase !== 'vote') return fail('Pas en phase de vote.');
    const p = this.player(playerId);
    if (!p?.alive) return fail('Seuls les survivants votent.');
    if (this.deadline !== null && this.now() > this.deadline) return fail('Le vote est terminé.');
    if (targetId !== null) {
      const t = this.player(targetId);
      if (!t?.alive) return fail('Candidat invalide.');
      if (t.id === p.id) return fail('Tu ne peux pas voter pour toi-même.');
      if (this.candidates && !this.candidates.includes(t.id)) return fail('Candidat hors second tour.');
    }
    if (this.votes.has(playerId)) return fail('Ton vote est déjà confirmé.');
    this.votes.set(playerId, targetId); // null = vote blanc explicite ; verrouillé ensuite
    // Tous les survivants ont confirmé : clôture immédiate, même dépouillement qu'à l'expiration.
    if (this.alive().every((a) => this.votes.has(a.id))) return this.closeVote();
    return ok;
  }

  closeVote(): ActionResult {
    if (this.phase !== 'vote') return fail('Pas en phase de vote.');
    const tally: Record<string, number> = {};
    for (const [voter, target] of this.votes) {
      if (!target || !this.player(voter)?.alive) continue;
      tally[target] = (tally[target] ?? 0) + 1;
    }
    // Les votes blancs sont comptés à part : ils ne concurrencent jamais les votes contre un joueur.
    const lead = leaders(tally);

    const round = this.round;
    const confirmed = [...this.votes.entries()].filter(([v]) => this.player(v)?.alive);
    const blank = confirmed.filter(([, t]) => t === null).length;
    const absent = this.alive().length - confirmed.length;
    if (lead.length === 1) {
      const e = this.player(lead[0])!;
      e.alive = false;
      e.revealed = true;
      this.announcement = { kind: 'vote', round, outcome: 'eliminated', eliminatedId: e.id, tally, blank, absent };
    } else {
      this.announcement = {
        kind: 'vote',
        round,
        outcome: lead.length > 1 ? 'tie' : 'none',
        tally,
        blank,
        absent,
      };
    }
    this.votes.clear();
    this.candidates = null;
    this.deadline = null;
    this.voteStage = 1;
    if (!this.checkVictory()) {
      this.round++;
      this.phase = 'words';
      this.debriefOnly = false;
      this.lastWords = this.currentWords;
      this.currentWords = null;
      for (const p of this.players) p.word = null; // les mots changent à chaque round, les rôles non
      this.order = [];
    }
    return ok;
  }

  // ───────── chat privé des imposteurs ─────────
  /**
   * Accès au chat (envoi et réception de l’historique) : rôles révélés, partie en cours, joueur imposteur vivant,
   * et au moins deux imposteurs vivants. Un imposteur éliminé perd l’accès, comme tous à la fin de partie.
   */
  canChat(playerId: string): boolean {
    const p = this.player(playerId);
    if (!p?.alive || p.role !== 'impostor') return false;
    if (!this.rolesRevealed || this.phase === 'lobby' || this.phase === 'ended') return false;
    return this.aliveImpostors().length >= 2;
  }

  sendChat(playerId: string, textRaw: unknown): ActionResult {
    if (!this.canChat(playerId)) return fail('Chat réservé aux imposteurs en jeu.');
    if (typeof textRaw !== 'string') return fail('Message invalide.');
    const text = cleanText(textRaw, 10_000);
    if (!text) return fail('Écris un message avant de l’envoyer.');
    if ([...text].length > MAX_CHAT_LENGTH) return fail(`Message trop long (${MAX_CHAT_LENGTH} caractères maximum).`);
    const p = this.player(playerId)!;
    this.chat.push({ id: ++this.chatSeq, playerId, name: p.name, text, at: this.now() });
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
    this.touch();
    return ok;
  }

  // ───────── victoire ─────────
  /**
   * Règle unique, sur les joueurs vivants uniquement (un déconnecté reste vivant) :
   * 1. aucun imposteur → civils ; 2. imposteurs ≥ civils → imposteurs ; 3. sinon la partie continue.
   */
  evaluateVictory(): Role | null {
    const imp = this.aliveImpostors().length;
    const civ = this.aliveCivils().length;
    if (imp === 0) return 'civil';
    if (imp >= civ) return 'impostor';
    return null;
  }

  private checkVictory(): boolean {
    const w = this.evaluateVictory();
    if (!w) return false;
    this.finish(w, 'victory');
    return true;
  }

  /** Fin de partie : le serveur seul désigne le gagnant ; plus aucune action de jeu ni chrono. */
  private finish(winner: Role | null, reason: 'victory' | 'interrupted') {
    this.phase = 'ended';
    this.winner = winner;
    this.endReason = reason;
    this.debriefOnly = false;
    this.deadline = null;
    this.order = [];
    this.victimPicks.clear();
    this.votes.clear();
    this.candidates = null;
  }

  // ───────── interruption par l'organisateur ─────────
  /**
   * Fin immédiate, sans gagnant : aucun vote dépouillé, aucune élimination ajoutée, chronos invalidés
   * (deadline nulle). `expectedGame` rattache la requête à une partie précise : une ancienne requête
   * ne touche jamais une partie suivante.
   */
  interrupt(expectedGame?: number): ActionResult {
    if (expectedGame !== undefined && expectedGame !== this.gameIndex) return fail('Cette partie n’est plus en cours.');
    if (this.phase === 'lobby' || this.phase === 'ended') return fail('Aucune partie en cours à terminer.');
    this.finish(null, 'interrupted');
    return ok;
  }

  // ───────── manche « débrief et vote uniquement » ─────────
  /** Entre deux manches d'une partie commencée et non terminée (jamais pendant une phase active). */
  canDebriefOnly(): boolean {
    return this.phase === 'words' && this.rolesRevealed && this.lastWords !== null && this.evaluateVictory() === null;
  }

  /**
   * Nouvelle manche sans découverte, indices ni victime : mêmes rôles, mots et éliminations,
   * entrée directe dans le débrief. Le numéro de manche a déjà avancé à la fin du vote précédent.
   * `expectedRound` écarte une commande périmée ; la garde de phase empêche tout double lancement.
   */
  startDebriefRound(expectedRound?: number): ActionResult {
    if (expectedRound !== undefined && expectedRound !== this.round) return fail('Cette manche n’est plus d’actualité.');
    if (!this.canDebriefOnly()) return fail('Impossible de lancer un débrief et vote maintenant.');
    const w = this.lastWords!;
    this.currentWords = w;
    for (const p of this.players) p.word = p.role === 'civil' ? w.civil : w.impostor;
    this.announcement = null;
    this.victimPicks.clear();
    this.votes.clear();
    this.candidates = null;
    this.voteStage = 1;
    this.order = [];
    this.currentIdx = 0;
    this.debriefOnly = true;
    this.clueLog.push({ round: this.round, debriefOnly: true, entries: [] });
    this.phase = 'debrief';
    this.deadline = this.now() + DEBRIEF_MS;
    return ok;
  }

  // ───────── remise à zéro ─────────
  /** Nouvelle partie (après la fin) : même salon, mêmes joueurs, mêmes réglages. */
  newGame(): ActionResult {
    if (this.phase !== 'ended') return fail('La partie n’est pas terminée.');
    this.reset();
    return ok;
  }

  /** Recommencer pendant une partie en cours (même remise à zéro). */
  restartGame(): ActionResult {
    if (this.phase === 'lobby') return fail('Aucune partie à recommencer.');
    this.reset();
    return ok;
  }

  private reset() {
    for (const p of this.players) {
      p.alive = true;
      p.role = null;
      p.word = null;
      p.revealed = false;
    }
    this.phase = 'lobby';
    this.round = 0;
    this.currentWords = null;
    this.history = [];
    this.deadline = null; // le serveur annule le timer au commit
    this.order = [];
    this.currentIdx = 0;
    this.clueLog = [];
    this.lastFirst = null;
    this.firstCounts.clear();
    this.victimPicks.clear();
    this.votes.clear();
    this.voteStage = 1;
    this.candidates = null;
    this.announcement = null;
    this.winner = null;
    this.endReason = null;
    this.debriefOnly = false;
    this.lastWords = null;
    this.rolesRevealed = false;
    this.chat = [];
    this.gameIndex++;
  }

  // ───────── temps ─────────
  /**
   * Échéance serveur : à appeler quand `deadline` est atteinte.
   * `armedFor` : échéance pour laquelle le chrono a été armé ; si elle a changé (phase, tour, remise à zéro),
   * ce chrono est périmé et n'agit pas.
   */
  tick(armedFor?: number): void {
    if (this.deadline === null || this.now() < this.deadline) return;
    if (armedFor !== undefined && armedFor !== this.deadline) return;
    if (this.phase === 'shuffle') {
      this.rolesRevealed = true;
      this.phase = 'discovery';
      this.deadline = this.now() + DISCOVERY_MS;
    } else if (this.phase === 'discovery') this.startClues();
    else if (this.phase === 'clues') this.endTurn(null, 'timeout');
    else if (this.phase === 'victim') this.resolveVictimOnExpiry();
    else if (this.phase === 'debrief') this.startVote();
    else if (this.phase === 'vote') this.closeVote();
  }
}
