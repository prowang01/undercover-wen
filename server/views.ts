import type { ClientState, Role } from '../shared/types';
import type { Game } from './game';

export type Identity = { kind: 'visitor' } | { kind: 'host' } | { kind: 'player'; id: string };

/**
 * Construit l'état envoyé à UN client. C'est le seul endroit qui décide
 * quels secrets (rôles, mots, choix) quittent le serveur.
 */
export function viewFor(g: Game, who: Identity, now: number): ClientState {
  const ended = g.phase === 'ended';
  const state: ClientState = {
    serverNow: now,
    code: g.code,
    viewer: who.kind,
    phase: g.phase,
    round: g.round,
    players: g.players.map((p) => ({
      id: p.id,
      name: p.name,
      animal: p.animal,
      alive: p.alive,
      connected: p.connected,
      ...(p.revealed || ended ? { revealedRole: p.role ?? undefined } : {}),
    })),
    takenAnimals: g.players.map((p) => p.animal),
    impostorCount: g.impostorCount,
    maxPlayers: g.maxPlayers,
    gameIndex: g.gameIndex,
    startIssue: g.phase === 'lobby' ? g.startIssue() : null,
    hostConnected: g.hostConnected,
    deadline: g.deadline,
    order: g.order,
    currentIdx: g.currentIdx,
    turnMs: g.turnMs,
    clueLog: g.clueLog,
    voteStage: g.voteStage,
    candidates: g.candidates,
    ballots: {
      cast: g.votes.size,
      total: g.alive().length,
    },
    votedIds: g.phase === 'vote' ? [...g.votes.keys()] : [],
    announcement: g.announcement,
    winner: g.winner,
    endReason: g.endReason,
    debriefOnly: g.debriefOnly,
    canDebriefOnly: g.canDebriefOnly(),
  };

  if (ended) {
    const roles: Record<string, Role> = {};
    for (const p of g.players) if (p.role) roles[p.id] = p.role;
    state.reveal = { roles, history: g.history };
  }

  if (who.kind === 'player') {
    const me = g.player(who.id);
    if (me) {
      const teammates = me.role === 'impostor' ? g.players.filter((p) => p.role === 'impostor' && p.id !== me.id).map((p) => p.id) : [];
      const teamPicks: Record<string, string | null> = {};
      const victimView =
        me.role === 'impostor' && me.alive && g.phase === 'victim'
          ? { tally: g.victimTally(), total: g.aliveImpostors().length, unanimous: g.unanimousTarget() }
          : undefined;
      if (victimView) {
        for (const imp of g.aliveImpostors()) teamPicks[imp.id] = g.victimPicks.get(imp.id) ?? null;
      }
      // Tant que le mélange initial n'est pas fini, aucun rôle ni mot n'est envoyé.
      const shown = g.rolesRevealed || g.phase === 'ended';
      state.me = {
        id: me.id,
        alive: me.alive,
        role: shown ? me.role : null,
        word: shown ? me.word : null,
        teammates: shown ? teammates : [],
        teamPicks,
        victim: victimView,
        myPick: g.victimPicks.get(me.id) ?? null,
        myVote: g.phase === 'vote' ? g.votes.get(me.id) : undefined,
        // Historique transmis seulement si l’accès est vérifié pour ce joueur, à chaque état envoyé.
        ...(g.canChat(me.id) ? { chat: g.chat } : {}),
      };
    }
  }

  if (who.kind === 'host') {
    const roles: Record<string, Role> = {};
    const words: Record<string, string | null> = {};
    for (const p of g.players) {
      if (p.role) roles[p.id] = p.role;
      words[p.id] = p.word;
    }
    const picks: Record<string, string | null> = {};
    for (const imp of g.aliveImpostors()) picks[imp.id] = g.victimPicks.get(imp.id) ?? null;
    state.host = {
      roles,
      words,
      currentWords: g.currentWords,
      reusableWords: g.reusableWords(),
      victimPicks: g.phase === 'victim' ? picks : {},
      victim:
        g.phase === 'victim' ? { tally: g.victimTally(), total: g.aliveImpostors().length, unanimous: g.unanimousTarget() } : undefined,
    };
  }

  return state;
}
