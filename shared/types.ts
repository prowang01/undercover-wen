export type Phase = 'lobby' | 'words' | 'shuffle' | 'discovery' | 'clues' | 'victim' | 'debrief' | 'vote' | 'ended';
export type Role = 'civil' | 'impostor';
export type Viewer = 'visitor' | 'player' | 'host';

export interface PublicPlayer {
  id: string;
  name: string;
  animal: string;
  alive: boolean;
  connected: boolean;
  /** Rôle révélé publiquement (uniquement après une élimination par vote, ou en fin de partie). */
  revealedRole?: Role;
}

/** Motif d'un passage sans indice. */
export type ClueSkip = 'timeout' | 'host';
export const CLUE_SKIP_LABEL: Record<ClueSkip, string> = {
  timeout: 'Aucun indice — temps écoulé',
  host: 'Tour passé par l’organisateur',
};
export const MAX_CLUE_LENGTH = 80;
/**
 * Capacité maximale d’un salon (organisateur non compté). Limite explicite, indépendante du nombre de portraits :
 * chaque joueur a un animal distinct, le catalogue doit donc en contenir au moins autant (vérifié par les tests).
 */
export const MAX_PLAYERS = 25;

/** Chat privé des imposteurs : longueur maximale d’un message et nombre de messages gardés par partie. */
export const MAX_CHAT_LENGTH = 200;
export const CHAT_HISTORY = 50;
/** Message du chat privé (texte brut, identité figée à l’envoi). */
export interface ChatMessage {
  id: number;
  playerId: string;
  name: string;
  text: string;
  at: number;
}

/** Un passage de la manche : identité figée au moment du tirage de l'ordre. */
export interface ClueEntry {
  playerId: string;
  name: string;
  animal: string;
  /** Indice envoyé (texte brut). null tant que le joueur n'est pas passé, ou s'il a été passé sans indice. */
  clue: string | null;
  skip: ClueSkip | null;
}
export interface RoundClues {
  round: number;
  /** Manche « Débrief et vote uniquement » : aucun passage prévu. */
  debriefOnly: boolean;
  /** Dans l'ordre de passage prévu. */
  entries: ClueEntry[];
}

export type Announcement =
  | { kind: 'victim'; round: number; victimId: string }
  | {
      kind: 'vote';
      round: number;
      outcome: 'eliminated' | 'tie' | 'none' | 'blank';
      eliminatedId?: string;
      tally: Record<string, number>;
      /** Votes blancs confirmés (ne ciblent personne). */
      blank: number;
      /** Survivants n'ayant rien confirmé avant la clôture. */
      absent: number;
    };

export interface VictimState {
  tally: Record<string, number>;
  total: number;
  unanimous: string | null;
}

export interface ClientState {
  serverNow: number;
  code: string;
  viewer: Viewer;
  phase: Phase;
  round: number;
  players: PublicPlayer[];
  takenAnimals: string[];
  impostorCount: number;
  maxPlayers: number;
  /** Nombre de remises à zéro du salon (0 = première partie). */
  gameIndex: number;
  /** Raison précise d'un lancement impossible (null si le lancement est possible). */
  startIssue: string | null;
  hostConnected: boolean;
  deadline: number | null;
  /** Ordre de passage des indices (ids), joueurs vivants du tour. */
  order: string[];
  currentIdx: number;
  /** Durée maximale d'un tour d'indice (ms). */
  turnMs: number;
  /** Historique public des indices, une entrée par manche (aucun secret). */
  clueLog: RoundClues[];
  voteStage: 1 | 2;
  candidates: string[] | null;
  ballots: { cast: number; total: number };
  /** Ids des survivants ayant confirmé un vote (cible ou blanc non révélés). Pendant le vote uniquement. */
  votedIds: string[];
  announcement: Announcement | null;
  winner: Role | null;
  /** 'victory' : un camp a gagné ; 'interrupted' : fin décidée par l'organisateur (aucun gagnant). */
  endReason: 'victory' | 'interrupted' | null;
  /** La manche en cours est un « Débrief et vote uniquement ». */
  debriefOnly: boolean;
  /** L'organisateur peut lancer un débrief et vote sans manche normale (entre deux manches, partie non finie). */
  canDebriefOnly: boolean;

  me?: {
    id: string;
    alive: boolean;
    role: Role | null;
    word: string | null;
    teammates: string[];
    /** Choix de victime de chaque imposteur vivant (visible des imposteurs). */
    teamPicks: Record<string, string | null>;
    /** Imposteurs survivants uniquement : sélections par cible, dénominateur, cible unanime. */
    victim?: VictimState;
    myPick: string | null;
    /** undefined = pas de vote ; null = abstention explicite ; string = candidat. */
    myVote: string | null | undefined;
    /**
     * Chat privé des imposteurs : présent uniquement si ce joueur y a accès (imposteur vivant, rôles révélés,
     * au moins deux imposteurs vivants, partie en cours). Absent pour tous les autres, organisateur compris.
     */
    chat?: ChatMessage[];
  };

  host?: {
    roles: Record<string, Role>;
    words: Record<string, string | null>;
    currentWords: { civil: string; impostor: string } | null;
    /** Paire active réutilisable entre deux manches (organisateur seul). */
    reusableWords: { civil: string; impostor: string } | null;
    victimPicks: Record<string, string | null>;
    victim?: VictimState;
  };

  /** Fin de partie : tout est révélé. */
  reveal?: {
    roles: Record<string, Role>;
    history: { round: number; civil: string; impostor: string }[];
  };
}

export type ActionResult = { ok: true } | { ok: false; error: string };
