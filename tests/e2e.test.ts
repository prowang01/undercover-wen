import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { io, type Socket } from 'socket.io-client';
import type { ClientState } from '../shared/types';

const PORT = 3917;
const URL = `http://localhost:${PORT}`;
let server: ChildProcess;

interface Client { s: Socket; state?: ClientState; token?: string }
const emit = <T>(s: Socket, ev: string, p: unknown) => new Promise<T>((r) => s.emit(ev, p, r));
const until = async (c: Client, f: (s: ClientState) => boolean) => {
  for (let i = 0; i < 100; i++) { if (c.state && f(c.state)) return c.state; await new Promise((r) => setTimeout(r, 30)); }
  throw new Error('timeout ' + JSON.stringify(c.state?.phase));
};
const connect = (): Client => {
  const c: Client = { s: io(URL, { forceNew: true, transports: ['websocket'] }) };
  c.s.on('state', (st: ClientState) => (c.state = st));
  return c;
};

beforeAll(async () => {
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), UW_DISCOVERY_MS: '400', UW_SHUFFLE_MS: '300', UW_TURN_MS: '1500' } });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`${URL}/healthz`)).ok) return; } catch { /* attente */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('serveur non démarré');
});
afterAll(() => server.kill());

describe('multijoueur de bout en bout', () => {
  it('2 sessions, partie jusqu’à la victoire, reprise après déconnexion, confidentialité', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', {});
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    await until(host, (s) => s.viewer === 'host');

    const animals = ['renard', 'loup', 'ours', 'hibou', 'lapin', 'cerf', 'raton'];
    const players: Client[] = [];
    for (let i = 0; i < 7; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      const r = await emit<{ ok: boolean; token: string }>(c.s, 'player:join', { name: `J${i}`, animal: animals[i] });
      expect(r.ok).toBe(true);
      c.token = r.token;
      players.push(c);
    }
    // même animal refusé
    const dup = connect();
    await emit(dup.s, 'session:resume', { code: created.code });
    expect((await emit<{ ok: boolean }>(dup.s, 'player:join', { name: 'Dup', animal: 'renard' })).ok).toBe(false);

    expect((await emit<{ ok: boolean }>(players[0].s, 'act', { type: 'start' })).ok).toBe(false); // un joueur ne peut pas lancer
    await emit(host.s, 'act', { type: 'setSettings', impostors: 2 });
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words');
    await emit(host.s, 'act', { type: 'setWords', civil: 'MOTCIVIL', impostor: 'MOTIMPO' });
    await until(host, (s) => s.phase === 'shuffle' && s.deadline !== null);
    for (const c of players) expect(c.state!.me!.role).toBeNull(); // rien ne fuite pendant le mélange
    await until(host, (s) => s.phase === 'discovery');
    await until(host, (s) => s.phase === 'clues'); // passage automatique à l'échéance serveur

    // confidentialité sur le fil
    const roles = host.state!.host!.roles;
    for (const c of players) {
      const json = JSON.stringify(c.state);
      const me = c.state!.me!;
      expect(json).not.toContain(me.role === 'civil' ? 'MOTIMPO' : 'MOTCIVIL');
      expect(c.state!.host).toBeUndefined();
      expect(roles[me.id]).toBe(me.role);
    }

    // déconnexion + reprise : même rôle, même mot
    const p0 = players[0];
    const before = p0.state!.me!;
    p0.s.disconnect();
    await until(host, (s) => s.players.some((p) => !p.connected));
    expect(host.state!.players.filter((p) => p.alive).length).toBe(7); // pas d'élimination
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: p0.token });
    const st = await until(back, (s) => s.viewer === 'player');
    expect(st.me!.role).toBe(before.role);
    expect(st.me!.word).toBe(before.word);
    players[0] = back;

    // le joueur attendu confirme lui-même ; un autre joueur est refusé
    const speaker = players.find((c) => c.state!.me!.id === host.state!.order[0])!;
    const notSpeaker = players.find((c) => c !== speaker)!;
    expect((await emit<{ ok: boolean }>(notSpeaker.s, 'act', { type: 'submitClue', index: 0, text: 'x' })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(speaker.s, 'act', { type: 'submitClue', index: 0, text: '  <b>soleil</b>  ' })).ok).toBe(true);
    await until(notSpeaker, (s) => s.currentIdx === 1);
    // historique public : texte brut, visible de tous, sans rôle ni mot
    expect(notSpeaker.state!.clueLog[0].entries[0].clue).toBe('<b>soleil</b>');
    expect(JSON.stringify(notSpeaker.state!.clueLog)).not.toMatch(/MOTCIVIL|MOTIMPO|impostor/);
    while (host.state!.phase === 'clues') {
      await emit(host.s, 'act', { type: 'nextPlayer' });
      await new Promise((r) => setTimeout(r, 40));
    }
    await until(host, (s) => s.phase === 'victim');
    const imps = players.filter((c) => c.state!.me!.role === 'impostor');
    const civ = players.find((c) => c.state!.me!.role === 'civil')!;
    expect((await emit<{ ok: boolean }>(civ.s, 'act', { type: 'pickVictim', targetId: civ.state!.me!.id })).ok).toBe(false);
    await emit(imps[0].s, 'act', { type: 'pickVictim', targetId: civ.state!.me!.id });
    await until(imps[1], (s) => s.me!.teamPicks[imps[0].state!.me!.id] === civ.state!.me!.id);
    expect(civ.state!.me!.teamPicks).toEqual({});
    expect(civ.state!.me!.victim).toBeUndefined();
    expect(civ.state!.deadline).not.toBeNull(); // les civils voient le chrono
    expect((await emit<{ ok: boolean }>(imps[0].s, 'act', { type: 'confirmVictim' })).ok).toBe(false); // 1/2
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'resolveVictim' })).ok).toBe(false); // plus d'arbitrage hôte
    await emit(imps[1].s, 'act', { type: 'pickVictim', targetId: civ.state!.me!.id });
    await until(imps[0], (s) => s.me!.victim?.unanimous === civ.state!.me!.id);
    expect((await emit<{ ok: boolean }>(civ.s, 'act', { type: 'confirmVictim' })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(imps[1].s, 'act', { type: 'confirmVictim' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'debrief');
    await emit(host.s, 'act', { type: 'skipDebrief' });
    await until(host, (s) => s.phase === 'vote');
    const survivors = players.filter((c) => c.state!.me!.alive);
    // le vote d'un mort est refusé
    expect((await emit<{ ok: boolean }>(civ.s, 'act', { type: 'vote', targetId: survivors[0].state!.me!.id })).ok).toBe(false);
    // tous votent le même imposteur
    const target = imps[0].state!.me!.id;
    for (const c of survivors) if (c.state!.me!.id !== target) await emit(c.s, 'act', { type: 'vote', targetId: target });
    await emit(host.s, 'act', { type: 'closeVote' });
    await until(host, (s) => s.phase === 'words' || s.phase === 'ended');
    expect(host.state!.players.find((p) => p.id === target)!.revealedRole).toBe('impostor');
    [host, dup, ...players].forEach((c) => c.s.disconnect());
  }, 30000);
});

describe('parcours avant lancement', () => {
  it('création avec paramètres, arrivée par code, salon plein, droits, lancement anticipé', async () => {
    const host = connect();
    const bad = await emit<{ ok: boolean }>(host.s, 'room:create', { maxPlayers: 4, impostors: 3 });
    expect(bad.ok).toBe(false);
    const created = await emit<{ ok: boolean; code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 4, impostors: 1 });
    expect(created.ok).toBe(true);
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const h = await until(host, (s) => s.viewer === 'host');
    expect(h.maxPlayers).toBe(4);
    expect(h.players.length).toBe(0); // l'organisateur n'est pas compté

    // code saisi en minuscules avec espaces
    const joiner = connect();
    const chk = await emit<{ ok: boolean; code: string; status: string }>(joiner.s, 'room:check', { code: `  ${created.code.toLowerCase()} ` });
    expect(chk).toMatchObject({ ok: true, code: created.code, status: 'open' });
    expect((await emit<{ ok: boolean }>(joiner.s, 'room:check', { code: 'ZZZZZ' })).ok).toBe(false);

    const joined: Client[] = [];
    for (let i = 0; i < 3; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: ` ${created.code.toLowerCase()}` });
      const r = await emit<{ ok: boolean; token: string }>(c.s, 'player:join', { name: `J${i}`, animal: ANIMAL[i] });
      expect(r.ok).toBe(true); c.token = r.token; joined.push(c);
    }
    await until(host, (s) => s.players.length === 3);
    expect((await emit<{ status: string }>(joiner.s, 'room:check', { code: created.code })).status).toBe('open');
    const c4 = connect();
    await emit(c4.s, 'session:resume', { code: created.code });
    expect((await emit<{ ok: boolean }>(c4.s, 'player:join', { name: 'Z', animal: 'chat' })).ok).toBe(true);
    await until(host, (s) => s.players.length === 4);
    expect((await emit<{ status: string }>(joiner.s, 'room:check', { code: created.code })).status).toBe('full');
    const c5 = connect();
    await emit(c5.s, 'session:resume', { code: created.code });
    expect((await emit<{ ok: boolean; error: string }>(c5.s, 'player:join', { name: 'Trop', animal: 'canard' })).ok).toBe(false); // plein, vérifié serveur
    c5.s.disconnect();

    // droits : un joueur ne modifie pas les paramètres ni ne lance
    expect((await emit<{ ok: boolean }>(joined[0].s, 'act', { type: 'setSettings', maxPlayers: 10 })).ok).toBe(false);
    expect(joined[0].state!.host).toBeUndefined();
    // capacité < inscrits refusée côté serveur ; synchro aux joueurs
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'setSettings', maxPlayers: 3 })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'setSettings', maxPlayers: 8, impostors: 2 })).ok).toBe(true);
    await until(joined[1], (s) => s.maxPlayers === 8 && s.impostorCount === 2);
    // départ synchronisé
    await emit(c4.s, 'player:leave', {});
    await until(host, (s) => s.players.length === 3);
    // lancement avant capacité max (3/8), 2 imposteurs sur 3 impossible → raison précise
    expect(host.state!.startIssue).toMatch(/imposteur/);
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'setSettings', impostors: 1 })).ok).toBe(true);
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words');
    expect((await emit<{ status: string }>(joiner.s, 'room:check', { code: created.code })).status).toBe('started');
    [host, joiner, c4, ...joined].forEach((c) => c.s.disconnect());
  }, 30000);
});
const ANIMAL = ['renard', 'loup', 'ours', 'hibou'];

describe('enchaîner deux parties dans le même salon', () => {
  it('mêmes liens, rien de l’ancienne partie, mélange rejoué une fois par partie', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 6, impostors: 1 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const ps: Client[] = [];
    for (let i = 0; i < 4; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      c.token = (await emit<{ token: string }>(c.s, 'player:join', { name: `P${i}`, animal: ANIMAL[i] })).token;
      ps.push(c);
    }
    await until(host, (s) => s.players.length === 4);
    const play = async () => {
      expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'start' })).ok).toBe(true);
      await until(host, (s) => s.phase === 'words');
      await emit(host.s, 'act', { type: 'setWords', civil: 'A', impostor: 'B' });
      await until(host, (s) => s.phase === 'shuffle');
      await until(host, (s) => s.phase === 'discovery');
      await until(host, (s) => s.phase === 'clues');
    };
    await play();
    const roles1 = host.state!.host!.roles;
    // un joueur ne peut ni recommencer ni lancer une nouvelle partie
    expect((await emit<{ ok: boolean }>(ps[0].s, 'act', { type: 'restartGame' })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(ps[0].s, 'act', { type: 'newGame' })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'newGame' })).ok).toBe(false); // pas terminée
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'endGame', winner: 'impostor' })).ok).toBe(false); // plus de fin manuelle
    // victoire réelle : l'attaque (3 civils → 2 / 1 imposteur) puis le vote élimine l'imposteur
    while (host.state!.phase === 'clues') await emit(host.s, 'act', { type: 'nextPlayer' });
    await until(host, (s) => s.phase === 'victim');
    const impC = ps.find((c) => c.state!.me!.role === 'impostor')!;
    const victimC = ps.find((c) => c.state!.me!.role === 'civil')!;
    await emit(impC.s, 'act', { type: 'pickVictim', targetId: victimC.state!.me!.id });
    expect((await emit<{ ok: boolean }>(impC.s, 'act', { type: 'confirmVictim' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'debrief');
    await emit(host.s, 'act', { type: 'skipDebrief' });
    await until(host, (s) => s.phase === 'vote');
    for (const c of ps) if (c !== impC && c !== victimC) await emit(c.s, 'act', { type: 'vote', targetId: impC.state!.me!.id });
    await emit(host.s, 'act', { type: 'closeVote' });
    const end = await until(host, (s) => s.phase === 'ended');
    expect(end.winner).toBe('civil');
    await until(ps[0], (s) => s.phase === 'ended' && s.winner === 'civil'); // synchronisé chez les joueurs
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'nextPlayer' })).ok).toBe(false);
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'newGame' })).ok).toBe(true);
    const lobby = await until(host, (s) => s.phase === 'lobby');
    expect(lobby.code).toBe(created.code);
    expect(lobby.players).toHaveLength(4);
    expect(lobby.round).toBe(0);
    expect(lobby.deadline).toBeNull();
    expect(lobby.announcement).toBeNull();
    expect(lobby.winner).toBeNull(); // plus d'ancien gagnant
    expect(lobby.players.every((p) => p.alive && !p.revealedRole)).toBe(true);
    await until(ps[0], (s) => s.phase === 'lobby' && s.gameIndex === 1);
    // reconnexion avec les anciens jetons : même place
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: ps[1].token });
    expect((await until(back, (s) => s.viewer === 'player')).me!.role).toBeNull();
    await play(); // deuxième partie : le mélange est rejoué
    expect(Object.keys(host.state!.host!.roles)).toHaveLength(4);
    expect(roles1).toBeTruthy();
    // « Recommencer la partie » en cours
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'restartGame' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'lobby' && s.gameIndex === 2);
    [host, back, ...ps].forEach((c) => c.s.disconnect());
  }, 30000);
});

describe('limite de temps par tour (serveur)', () => {
  it('un tour sans indice expire seul, la reconnexion ne relance pas le délai, remise à zéro = plus de chrono', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 4, impostors: 1 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const ps: Client[] = [];
    for (let i = 0; i < 3; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      c.token = (await emit<{ token: string }>(c.s, 'player:join', { name: `T${i}`, animal: ANIMAL[i] })).token;
      ps.push(c);
    }
    await emit(host.s, 'act', { type: 'start' });
    await emit(host.s, 'act', { type: 'setWords', civil: 'A', impostor: 'B' });
    await until(host, (s) => s.phase === 'clues');
    const first = host.state!.deadline!;
    // reconnexion du joueur actif : l'échéance ne bouge pas
    const speaker = ps.find((c) => c.state!.me!.id === host.state!.order[0])!;
    speaker.s.disconnect();
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: speaker.token });
    expect((await until(back, (s) => s.viewer === 'player')).deadline).toBe(first);
    // expiration serveur : tour suivant, motif enregistré, nouveau délai
    const st = await until(host, (s) => s.currentIdx === 1);
    expect(st.clueLog[0].entries[0]).toMatchObject({ clue: null, skip: 'timeout' });
    expect(st.deadline!).toBeGreaterThan(first);
    // remise à zéro : l'ancien chrono ne fait plus rien
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'restartGame' })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 1800));
    expect(host.state!.phase).toBe('lobby');
    expect(host.state!.clueLog).toEqual([]);
    [host, back, ...ps].forEach((c) => c.s.disconnect());
  }, 20000);
});

describe('débrief et vote uniquement, interruption (sockets)', () => {
  it('droits, lancement unique, vote existant, interruption puis nouvelle partie', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 4, impostors: 1 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const ps: Client[] = [];
    for (let i = 0; i < 4; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      c.token = (await emit<{ token: string }>(c.s, 'player:join', { name: `D${i}`, animal: ANIMAL[i] })).token;
      ps.push(c);
    }
    const act = (c: Client, m: Record<string, unknown>) => emit<{ ok: boolean }>(c.s, 'act', m);
    await act(host, { type: 'start' });
    await act(host, { type: 'setWords', civil: 'A', impostor: 'B' });
    await until(host, (s) => s.phase === 'clues');
    // pas de débrief-vote pendant une phase active
    expect((await act(host, { type: 'startDebrief' })).ok).toBe(false);
    while (host.state!.phase === 'clues') { await act(host, { type: 'nextPlayer' }); await new Promise((r) => setTimeout(r, 30)); }
    await until(host, (s) => s.phase === 'victim');
    const imp = ps.find((c) => c.state!.me!.role === 'impostor')!;
    const civ = ps.find((c) => c.state!.me!.role === 'civil')!;
    await act(imp, { type: 'pickVictim', targetId: civ.state!.me!.id });
    await act(imp, { type: 'confirmVictim' });
    await act(host, { type: 'skipDebrief' });
    await until(host, (s) => s.phase === 'vote');
    await act(host, { type: 'closeVote' });
    const w = await until(host, (s) => s.phase === 'words' && s.round === 2);
    expect(w.canDebriefOnly).toBe(true);
    const roles = JSON.stringify(w.host!.roles);
    // droits : un joueur ne peut ni lancer ni interrompre
    expect((await act(ps[0], { type: 'startDebrief', round: 2 })).ok).toBe(false);
    expect((await act(ps[0], { type: 'interrupt' })).ok).toBe(false);
    expect((await act(host, { type: 'startDebrief', round: 1 })).ok).toBe(false); // périmée
    expect((await act(host, { type: 'startDebrief', round: 2 })).ok).toBe(true);
    expect((await act(host, { type: 'startDebrief', round: 2 })).ok).toBe(false); // double
    const d = await until(host, (s) => s.phase === 'debrief');
    expect(d.round).toBe(2);
    expect(d.debriefOnly).toBe(true);
    expect(JSON.stringify(d.host!.roles)).toBe(roles);
    expect(d.order).toEqual([]);
    expect(d.clueLog.at(-1)).toMatchObject({ round: 2, debriefOnly: true, entries: [] });
    // reconnexion : même phase, même échéance
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: ps[1].token });
    expect((await until(back, (s) => s.viewer === 'player')).deadline).toBe(d.deadline);
    await act(host, { type: 'skipDebrief' });
    await until(host, (s) => s.phase === 'vote');
    // interruption en plein vote : aucun dépouillement
    const gi = host.state!.gameIndex;
    expect((await act(host, { type: 'interrupt', gameIndex: gi + 5 })).ok).toBe(false);
    expect((await act(host, { type: 'interrupt', gameIndex: gi })).ok).toBe(true);
    const end = await until(ps[0], (s) => s.phase === 'ended');
    expect(end.endReason).toBe('interrupted');
    expect(end.winner).toBeNull();
    expect(end.deadline).toBeNull();
    expect(end.players.filter((p) => p.alive)).toHaveLength(3);
    expect((await act(host, { type: 'closeVote' })).ok).toBe(false);
    expect((await act(host, { type: 'interrupt', gameIndex: gi })).ok).toBe(false);
    expect((await act(host, { type: 'startDebrief', round: 2 })).ok).toBe(false);
    expect((await act(host, { type: 'newGame' })).ok).toBe(true);
    const lobby = await until(host, (s) => s.phase === 'lobby');
    expect(lobby.players).toHaveLength(4);
    expect(lobby.endReason).toBeNull();
    expect(lobby.maxPlayers).toBe(4);
    expect(lobby.host!.roles).toEqual({}); // aucun rôle redistribué
    expect(lobby.clueLog).toEqual([]);
    await new Promise((r) => setTimeout(r, 500));
    expect(host.state!.phase).toBe('lobby'); // pas de relance automatique
    expect((await act(host, { type: 'setSettings', maxPlayers: 5, impostors: 1 })).ok).toBe(true);
    expect((await act(host, { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words' && s.gameIndex === lobby.gameIndex);
    [host, back, ...ps].forEach((c) => c.s.disconnect());
  }, 30000);
});

describe('garder les mêmes mots (sockets)', () => {
  it('droits, paire privée, lancement unique, reconnexion, puis indices', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 4, impostors: 1 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const ps: Client[] = [];
    for (let i = 0; i < 4; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      c.token = (await emit<{ token: string }>(c.s, 'player:join', { name: `K${i}`, animal: ANIMAL[i] })).token;
      ps.push(c);
    }
    const act = (c: Client, m: Record<string, unknown>) => emit<{ ok: boolean }>(c.s, 'act', m);
    await act(host, { type: 'start' });
    await until(host, (s) => s.phase === 'words');
    expect((await act(host, { type: 'keepWords' })).ok).toBe(false); // première manche : saisie obligatoire
    await act(host, { type: 'setWords', civil: 'SOLEIL', impostor: 'LUNE' });
    await until(host, (s) => s.phase === 'clues');
    while (host.state!.phase === 'clues') { await act(host, { type: 'nextPlayer' }); await new Promise((r) => setTimeout(r, 30)); }
    await until(host, (s) => s.phase === 'victim');
    const imp = ps.find((c) => c.state!.me!.role === 'impostor')!;
    const civ = ps.find((c) => c.state!.me!.role === 'civil')!;
    await act(imp, { type: 'pickVictim', targetId: civ.state!.me!.id });
    await act(imp, { type: 'confirmVictim' });
    await act(host, { type: 'skipDebrief' });
    await until(host, (s) => s.phase === 'vote');
    await act(host, { type: 'closeVote' });
    const w = await until(host, (s) => s.phase === 'words' && s.round === 2);
    expect(w.host!.reusableWords).toEqual({ civil: 'SOLEIL', impostor: 'LUNE' });
    expect(JSON.stringify(ps[0].state)).not.toMatch(/reusableWords/);
    expect((await act(ps[0], { type: 'keepWords', round: 2 })).ok).toBe(false);
    expect((await act(host, { type: 'keepWords', round: 1 })).ok).toBe(false);
    // la préparation n'a rien lancé : reconnexion, même état, pas de chrono
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: ps[1].token });
    const b = await until(back, (s) => s.viewer === 'player');
    expect(b.phase).toBe('words');
    expect(b.deadline).toBeNull();
    expect((await act(host, { type: 'keepWords', round: 2 })).ok).toBe(true);
    expect((await act(host, { type: 'keepWords', round: 2 })).ok).toBe(false); // double lancement
    const d = await until(host, (s) => s.phase === 'clues'); // pas de découverte
    expect(d.round).toBe(2);
    expect(d.deadline).not.toBeNull();
    expect(d.host!.currentWords).toEqual({ civil: 'SOLEIL', impostor: 'LUNE' });
    for (const c of ps) {
      const me = c.state!.me!;
      expect(me.word).toBe(me.role === 'civil' ? 'SOLEIL' : 'LUNE');
    }
    expect(JSON.stringify(host.state!.clueLog)).not.toMatch(/SOLEIL|LUNE/);
    [host, back, ...ps].forEach((c) => c.s.disconnect());
  }, 30000);
});

describe('présence (sockets)', () => {
  it('plusieurs connexions : le joueur reste connecté tant qu’une reste ; déconnexion visible de l’organisateur', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 4, impostors: 1 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const a = connect();
    await emit(a.s, 'session:resume', { code: created.code });
    const tok = (await emit<{ token: string }>(a.s, 'player:join', { name: 'Pa', animal: 'renard' })).token;
    const id = (await until(host, (s) => s.players.length === 1)).players[0].id;
    const second = connect();
    await emit(second.s, 'session:resume', { code: created.code, playerToken: tok });
    await until(second, (s) => s.viewer === 'player');
    a.s.disconnect();
    await new Promise((r) => setTimeout(r, 300));
    expect(host.state!.players.find((p) => p.id === id)!.connected).toBe(true); // l'autre onglet est actif
    second.s.disconnect();
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === false);
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: tok });
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === true);
    [host, back].forEach((c) => c.s.disconnect());
  }, 15000);
});
