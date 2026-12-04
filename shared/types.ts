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
  voteStage: 1 | 2;
  candidates: string[] | null;
  ballots: { cast: number; total: number };
  /** Ids des survivants ayant confirmé un vote (cible ou blanc non révélés). Pendant le vote uniquement. */
  votedIds: string[];
  announcement: Announcement | null;
  winner: Role | null;
  endReason: 'victory' | null;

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
  };

  host?: {
    roles: Record<string, Role>;
    words: Record<string, string | null>;
    currentWords: { civil: string; impostor: string } | null;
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
