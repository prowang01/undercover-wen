import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { MAX_PLAYERS, type ClientState } from '../shared/types';
import { ANIMAL_IDS } from '../shared/animals';

// Harnais des tests par sockets.
// - Le serveur écoute sur un port libre choisi à chaque exécution (pas de port fixe qui collisionne
//   avec un serveur resté en vie ou un autre processus).
// - Chaque attente est un état observable (événement `state`) avec un délai explicite et un message
//   qui dit ce qui était attendu ; chaque acquittement a lui aussi un délai.
// - Tous les sockets ouverts sont fermés après chaque test, même en cas d'échec.
// Attention : un serveur diffuse à chaque client son propre `state`. Attendre l'état de l'hôte ne
// prouve PAS que les joueurs ont déjà reçu le leur : attendre chaque client dont on lit l'état.

const ACK_TIMEOUT_MS = 5000;
const STATE_TIMEOUT_MS = 5000;
let URL = '';
let server: ChildProcess | undefined;
const clients: Client[] = [];

interface Client {
  s: Socket;
  state?: ClientState;
  token?: string;
}

const emit = <T>(s: Socket, ev: string, p: unknown) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Pas d'acquittement pour « ${ev} » après ${ACK_TIMEOUT_MS} ms`)), ACK_TIMEOUT_MS);
    s.emit(ev, p, (r: T) => {
      clearTimeout(timer);
      resolve(r);
    });
  });

/** Attend que l'état de CE client satisfasse `f` (événement `state`, pas de sondage). */
const until = (c: Client, f: (s: ClientState) => boolean) =>
  new Promise<ClientState>((resolve, reject) => {
    if (c.state && f(c.state)) return resolve(c.state);
    const check = (st: ClientState) => {
      if (f(st)) {
        clearTimeout(timer);
        c.s.off('state', check);
        resolve(st);
      }
    };
    const timer = setTimeout(() => {
      c.s.off('state', check);
      reject(
        new Error(`Délai dépassé (${STATE_TIMEOUT_MS} ms) pour « ${f.toString()} » ; dernier état : phase=${c.state?.phase ?? 'aucun'}`),
      );
    }, STATE_TIMEOUT_MS);
    c.s.on('state', check); // enregistré après celui de connect() : c.state est déjà à jour
  });
/** Idem pour plusieurs clients : à utiliser avant de lire l'état des joueurs. */
const untilAll = (cs: Client[], f: (s: ClientState) => boolean) => Promise.all(cs.map((c) => until(c, f)));

const act = (c: Client, m: Record<string, unknown>) => emit<{ ok: boolean }>(c.s, 'act', m);
/** Fait avancer les indices jusqu'à la phase suivante, en attendant la réponse du serveur à chaque pas. */
const finishClues = async (host: Client) => {
  while (host.state!.phase === 'clues') {
    const idx = host.state!.currentIdx;
    await act(host, { type: 'nextPlayer' });
    await until(host, (s) => s.phase !== 'clues' || s.currentIdx !== idx);
  }
};
/** Laisse passer un délai pour vérifier qu'il ne se passe RIEN (assertion négative : seul cas où l'on dort). */
const quiet = (ms: number) => new Promise((r) => setTimeout(r, ms));

const connect = (): Client => {
  const c: Client = { s: io(URL, { forceNew: true, transports: ['websocket'], timeout: 5000 }) };
  c.s.on('state', (st: ClientState) => (c.state = st));
  clients.push(c);
  return c;
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const port = await freePort();
  URL = `http://localhost:${port}`;
  // `node --import tsx` (et non le binaire tsx) : un seul processus, donc `kill()` l'arrête vraiment.
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), UW_DISCOVERY_MS: '400', UW_SHUFFLE_MS: '300', UW_TURN_MS: '1500' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  let output = '';
  child.stdout!.on('data', (d) => (output += d));
  child.stderr!.on('data', (d) => (output += d));
  let exited: number | null | undefined;
  child.once('exit', (code) => (exited = code));
  for (let i = 0; i < 150; i++) {
    if (exited !== undefined)
      throw new Error(`Le serveur de test s'est arrêté (code ${exited}) :
${output}`);
    try {
      if ((await fetch(`${URL}/healthz`)).ok) return;
    } catch {
      /* pas encore à l'écoute */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Serveur de test non démarré après 15 s :
${output}`);
}, 20000);

afterEach(() => {
  for (const c of clients.splice(0)) c.s.disconnect();
});

afterAll(async () => {
  if (!server || server.exitCode !== null) return;
  const done = new Promise((r) => server!.once('exit', r));
  server.kill();
  await done;
});

describe('multijoueur de bout en bout', () => {
  it('2 sessions, partie jusqu’à la victoire, reprise après déconnexion, confidentialité', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', {});
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    await until(host, (s) => s.viewer === 'host');

    const animals = ANIMAL_IDS.slice(0, 7);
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
    expect((await emit<{ ok: boolean }>(dup.s, 'player:join', { name: 'Dup', animal: animals[0] })).ok).toBe(false);

    expect((await emit<{ ok: boolean }>(players[0].s, 'act', { type: 'start' })).ok).toBe(false); // un joueur ne peut pas lancer
    await emit(host.s, 'act', { type: 'setSettings', impostors: 2 });
    expect((await emit<{ ok: boolean }>(host.s, 'act', { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words');
    await emit(host.s, 'act', { type: 'setWords', civil: 'MOTCIVIL', impostor: 'MOTIMPO' });
    await until(host, (s) => s.phase === 'shuffle' && s.deadline !== null);
    for (const c of players) expect(c.state!.me!.role).toBeNull(); // rien ne fuite pendant le mélange
    await until(host, (s) => s.phase === 'discovery');
    await until(host, (s) => s.phase === 'clues'); // passage automatique à l'échéance serveur
    await untilAll(players, (s) => s.phase === 'clues'); // les joueurs reçoivent leur état à part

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
    await finishClues(host);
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
    await untilAll(players, (s) => s.phase === 'vote');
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
    const chk = await emit<{ ok: boolean; code: string; status: string }>(joiner.s, 'room:check', {
      code: `  ${created.code.toLowerCase()} `,
    });
    expect(chk).toMatchObject({ ok: true, code: created.code, status: 'open' });
    expect((await emit<{ ok: boolean }>(joiner.s, 'room:check', { code: 'ZZZZZ' })).ok).toBe(false);

    const joined: Client[] = [];
    for (let i = 0; i < 3; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: ` ${created.code.toLowerCase()}` });
      const r = await emit<{ ok: boolean; token: string }>(c.s, 'player:join', { name: `J${i}`, animal: ANIMAL[i] });
      expect(r.ok).toBe(true);
      c.token = r.token;
      joined.push(c);
    }
    await until(host, (s) => s.players.length === 3);
    expect((await emit<{ status: string }>(joiner.s, 'room:check', { code: created.code })).status).toBe('open');
    const c4 = connect();
    await emit(c4.s, 'session:resume', { code: created.code });
    expect((await emit<{ ok: boolean }>(c4.s, 'player:join', { name: 'Z', animal: ANIMAL_IDS[10] })).ok).toBe(true);
    await until(host, (s) => s.players.length === 4);
    expect((await emit<{ status: string }>(joiner.s, 'room:check', { code: created.code })).status).toBe('full');
    const c5 = connect();
    await emit(c5.s, 'session:resume', { code: created.code });
    const trop = await emit<{ ok: boolean; error: string }>(c5.s, 'player:join', { name: 'Trop', animal: ANIMAL_IDS[11] });
    expect(trop).toMatchObject({ ok: false, error: 'Ce salon est complet.' }); // plein, vérifié serveur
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
const ANIMAL = ANIMAL_IDS.slice(0, 4);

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
    await finishClues(host);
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
    await quiet(1800); // plus aucun chrono ne doit agir : on laisse passer > 1 délai de tour (1500 ms)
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
    await act(host, { type: 'start' });
    await act(host, { type: 'setWords', civil: 'A', impostor: 'B' });
    await until(host, (s) => s.phase === 'clues');
    // pas de débrief-vote pendant une phase active
    expect((await act(host, { type: 'startDebrief' })).ok).toBe(false);
    await finishClues(host);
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
    await quiet(500); // pas de relance automatique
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
    await act(host, { type: 'start' });
    await until(host, (s) => s.phase === 'words');
    expect((await act(host, { type: 'keepWords' })).ok).toBe(false); // première manche : saisie obligatoire
    await act(host, { type: 'setWords', civil: 'SOLEIL', impostor: 'LUNE' });
    await until(host, (s) => s.phase === 'clues');
    await finishClues(host);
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
    await untilAll(ps, (s) => s.phase === 'clues' && s.round === 2); // chaque joueur reçoit son propre état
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
    await quiet(300); // l'autre onglet est actif : rien ne doit changer
    expect(host.state!.players.find((p) => p.id === id)!.connected).toBe(true); // l'autre onglet est actif
    second.s.disconnect();
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === false);
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: tok });
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === true);
    [host, back].forEach((c) => c.s.disconnect());
  }, 15000);
});

describe('salon de 25 joueurs (sockets)', () => {
  it('25 animaux distincts, 26e refusé, reprise de place salon plein, manche complète jusqu’au résultat du vote', async () => {
    const host = connect();
    expect((await emit<{ ok: boolean }>(host.s, 'room:create', { maxPlayers: MAX_PLAYERS + 1, impostors: 1 })).ok).toBe(false);
    const created = await emit<{ ok: boolean; code: string; adminToken: string }>(host.s, 'room:create', {
      maxPlayers: MAX_PLAYERS,
      impostors: 3,
    });
    expect(created.ok).toBe(true);
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    await until(host, (s) => s.viewer === 'host' && s.maxPlayers === MAX_PLAYERS);

    const players: Client[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      const r = await emit<{ ok: boolean; token: string }>(c.s, 'player:join', { name: `Joueur ${i + 1}`, animal: ANIMAL_IDS[i] });
      expect(r.ok, `joueur ${i + 1}`).toBe(true);
      c.token = r.token;
      players.push(c);
    }
    const full = await until(host, (s) => s.players.length === MAX_PLAYERS);
    expect(new Set(full.players.map((p) => p.animal)).size).toBe(MAX_PLAYERS);
    expect(new Set(full.takenAnimals)).toEqual(new Set(ANIMAL_IDS.slice(0, MAX_PLAYERS)));

    // 26e : refusé côté serveur pour salon complet (la capacité est contrôlée avant l’animal)
    const extra = connect();
    expect((await emit<{ status: string }>(extra.s, 'room:check', { code: created.code })).status).toBe('full');
    await emit(extra.s, 'session:resume', { code: created.code });
    expect(await emit(extra.s, 'player:join', { name: 'Joueur 26', animal: ANIMAL_IDS[0] })).toMatchObject({
      ok: false,
      error: 'Ce salon est complet.',
    });
    expect((await until(extra, (s) => s.viewer === 'visitor')).players.length).toBe(MAX_PLAYERS);

    // reprise de place salon plein : même joueur, même animal, aucune place consommée
    const leaving = players[3];
    const id = (await until(leaving, (s) => !!s.me)).me!.id;
    leaving.s.disconnect();
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === false);
    const back = connect();
    expect(await emit(back.s, 'session:resume', { code: created.code, playerToken: leaving.token })).toMatchObject({
      ok: true,
      viewer: 'player',
    });
    const resumed = await until(back, (s) => s.viewer === 'player');
    expect(resumed.me!.id).toBe(id);
    expect(resumed.players.find((p) => p.id === id)!.animal).toBe(ANIMAL_IDS[3]);
    await until(host, (s) => s.players.find((p) => p.id === id)!.connected === true);
    expect(host.state!.players.length).toBe(MAX_PLAYERS);
    back.token = leaving.token;
    players[3] = back;

    // manche complète avec les règles existantes
    expect((await act(host, { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words');
    await act(host, { type: 'setWords', civil: 'NEIGE', impostor: 'GIVRE' });
    await untilAll(players, (s) => s.phase === 'clues');
    const roles = host.state!.host!.roles;
    expect(Object.values(roles).filter((r) => r === 'impostor').length).toBe(3);
    expect(host.state!.order.length).toBe(MAX_PLAYERS);
    for (const c of players) expect(c.state!.me!.word).toBe(c.state!.me!.role === 'civil' ? 'NEIGE' : 'GIVRE');
    await finishClues(host);
    expect(host.state!.clueLog[0].entries.length).toBe(MAX_PLAYERS);
    await untilAll(players, (s) => s.phase === 'victim');
    const imps = players.filter((c) => c.state!.me!.role === 'impostor');
    const victim = players.find((c) => c.state!.me!.role === 'civil')!.state!.me!.id;
    for (const c of imps) await act(c, { type: 'pickVictim', targetId: victim });
    await until(imps[0], (s) => s.me!.victim?.unanimous === victim);
    expect((await act(imps[0], { type: 'confirmVictim' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'debrief');
    await act(host, { type: 'skipDebrief' });
    await untilAll(players, (s) => s.phase === 'vote');

    // 23 votes contre un imposteur, son propre vote blanc ; la clôture est immédiate quand tous ont voté
    const survivors = players.filter((c) => c.state!.me!.alive);
    expect(survivors.length).toBe(MAX_PLAYERS - 1);
    const target = imps[0].state!.me!.id;
    for (const c of survivors) expect((await act(c, { type: 'vote', targetId: c === imps[0] ? null : target })).ok).toBe(true);
    const after = await until(host, (s) => s.phase === 'words');
    expect(after.announcement).toMatchObject({
      kind: 'vote',
      outcome: 'eliminated',
      eliminatedId: target,
      tally: { [target]: MAX_PLAYERS - 2 },
      blank: 1,
      absent: 0,
    });
    expect(after.players.find((p) => p.id === target)!.revealedRole).toBe('impostor');
    expect(after.players.filter((p) => p.alive).length).toBe(MAX_PLAYERS - 2);
    expect(after.round).toBe(2);
  }, 30000);
});

describe('chat privé des imposteurs (sockets)', () => {
  it('envoi, refus d’un civil, aucune fuite, reconnexion, retrait à l’élimination, vidé par une nouvelle partie', async () => {
    const host = connect();
    const created = await emit<{ code: string; adminToken: string }>(host.s, 'room:create', { maxPlayers: 6, impostors: 2 });
    await emit(host.s, 'session:resume', { code: created.code, adminToken: created.adminToken });
    const ps: Client[] = [];
    for (let i = 0; i < 6; i++) {
      const c = connect();
      await emit(c.s, 'session:resume', { code: created.code });
      c.token = (await emit<{ token: string }>(c.s, 'player:join', { name: `C${i}`, animal: ANIMAL_IDS[i] })).token;
      ps.push(c);
    }
    await until(host, (s) => s.players.length === 6);
    expect((await act(host, { type: 'start' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'words');
    // pendant le mélange : rôles non révélés, chat fermé
    await act(host, { type: 'setWords', civil: 'Sapin', impostor: 'Bambou' });
    await until(host, (s) => s.phase === 'shuffle');
    expect(await act(ps[0], { type: 'chat', text: 'trop tôt' })).toMatchObject({ ok: false });
    await untilAll(ps, (s) => s.phase === 'discovery' || s.phase === 'clues');
    const roles = host.state!.host!.roles;
    const imps = ps.filter((c) => roles[c.state!.me!.id] === 'impostor');
    const civs = ps.filter((c) => roles[c.state!.me!.id] === 'civil');
    expect(imps).toHaveLength(2);
    for (const c of imps) expect(c.state!.me!.chat).toEqual([]);
    for (const c of civs) expect(c.state!.me!.chat).toBeUndefined();

    // envoi : reçu par les deux imposteurs, en texte brut
    expect(await act(imps[0], { type: 'chat', text: '<i>On vise qui ?</i>' })).toEqual({ ok: true });
    await untilAll(imps, (s) => s.me!.chat?.length === 1);
    expect(imps[1].state!.me!.chat![0]).toMatchObject({ playerId: imps[0].state!.me!.id, text: '<i>On vise qui ?</i>' });
    expect(await act(imps[1], { type: 'chat', text: 'x'.repeat(201) })).toMatchObject({ ok: false });

    // tentative d’un civil par socket : refusée, rien de stocké, rien reçu
    expect(await act(civs[0], { type: 'chat', text: 'je veux lire' })).toEqual({ ok: false, error: 'Chat réservé aux imposteurs en jeu.' });
    const visitor = connect();
    await emit(visitor.s, 'session:resume', { code: created.code });
    await until(visitor, (s) => s.viewer === 'visitor');
    await quiet(200);
    for (const c of [...civs, host, visitor]) {
      const json = JSON.stringify(c.state);
      expect(json).not.toContain('On vise qui');
      expect(json).not.toContain('je veux lire');
    }
    expect(imps[0].state!.me!.chat).toHaveLength(1);

    // reconnexion autorisée : l’historique revient
    imps[1].s.disconnect();
    const back = connect();
    await emit(back.s, 'session:resume', { code: created.code, playerToken: imps[1].token });
    const resumed = await until(back, (s) => s.viewer === 'player');
    expect(resumed.me!.chat!.map((m) => m.text)).toEqual(['<i>On vise qui ?</i>']);
    back.token = imps[1].token;
    imps[1] = back;

    // élimination d’un imposteur au vote : l’éliminé et le dernier imposteur perdent l’accès
    await until(host, (s) => s.phase === 'clues');
    await finishClues(host);
    await until(host, (s) => s.phase === 'victim');
    await untilAll(imps, (s) => s.phase === 'victim');
    const victim = civs[0].state!.me!.id;
    for (const c of imps) await act(c, { type: 'pickVictim', targetId: victim });
    await until(imps[0], (s) => s.me!.victim?.unanimous === victim);
    expect((await act(imps[0], { type: 'confirmVictim' })).ok).toBe(true);
    await until(host, (s) => s.phase === 'debrief');
    await act(host, { type: 'skipDebrief' });
    const all = [...imps, ...civs.slice(1)];
    await untilAll(all, (s) => s.phase === 'vote');
    const target = imps[0].state!.me!.id;
    for (const c of all) await act(c, { type: 'vote', targetId: c === imps[0] ? civs[1].state!.me!.id : target });
    await until(host, (s) => s.phase === 'words');
    expect(host.state!.announcement).toMatchObject({ outcome: 'eliminated', eliminatedId: target });
    await untilAll(imps, (s) => s.phase === 'words');
    for (const c of imps) {
      expect(c.state!.me!.chat).toBeUndefined();
      expect(JSON.stringify(c.state)).not.toContain('On vise qui');
      expect(await act(c, { type: 'chat', text: 'encore là ?' })).toMatchObject({ ok: false });
    }

    // nouvelle partie : historique vidé
    await act(host, { type: 'interrupt', gameIndex: host.state!.gameIndex });
    await until(host, (s) => s.phase === 'ended');
    await act(host, { type: 'newGame' });
    await act(host, { type: 'start' });
    await until(host, (s) => s.phase === 'words');
    await act(host, { type: 'setWords', civil: 'Neige', impostor: 'Givre' });
    const players = [imps[0], imps[1], ...civs];
    await untilAll(players, (s) => s.gameIndex === 1 && (s.phase === 'discovery' || s.phase === 'clues'));
    const roles2 = host.state!.host!.roles;
    for (const c of players) {
      if (roles2[c.state!.me!.id] === 'impostor') expect(c.state!.me!.chat).toEqual([]);
      else expect(c.state!.me!.chat).toBeUndefined();
    }
  }, 30000);
});
