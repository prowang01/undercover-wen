import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { Game } from './game';
import { viewFor, type Identity } from './views';
import type { ActionResult } from '../shared/types';

const PORT = Number(process.env.PORT) || 3000;
const ROOM_TTL_MS = 12 * 3600_000;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { maxHttpBufferSize: 10_000 });

const rooms = new Map<string, Game>();
const timers = new Map<string, NodeJS.Timeout>();

const normCode = (c: unknown) => (typeof c === 'string' ? c.replace(/\s+/g, '').toUpperCase().slice(0, 8) : '');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

interface SockData {
  code?: string;
  who?: Identity;
}
const dataOf = (s: Socket) => s.data as SockData;

function broadcast(g: Game) {
  const room = io.sockets.adapter.rooms.get(g.code);
  if (!room) return;
  const now = Date.now();
  for (const sid of room) {
    const s = io.sockets.sockets.get(sid);
    let who = s && dataOf(s).who;
    // Joueur retiré (départ, exclusion) : il redevient simple visiteur.
    if (s && who?.kind === 'player' && !g.player(who.id)) who = dataOf(s).who = { kind: 'visitor' };
    if (s && who) s.emit('state', viewFor(g, who, now));
  }
}

/** (Re)programme le timer d'échéance serveur de la salle. */
function schedule(g: Game) {
  const old = timers.get(g.code);
  if (old) clearTimeout(old);
  timers.delete(g.code);
  if (g.deadline === null) return;
  const armedFor = g.deadline;
  const armedGame = g.gameIndex;
  const delay = Math.max(0, g.deadline - Date.now()) + 20;
  timers.set(
    g.code,
    setTimeout(() => {
      // Chrono périmé (phase, tour ou partie changés depuis son armement) : il n'agit jamais.
      if (g.gameIndex === armedGame) g.tick(armedFor);
      g.touch();
      schedule(g);
      broadcast(g);
    }, delay),
  );
}

function commit(g: Game) {
  g.touch();
  schedule(g);
  broadcast(g);
}

type Ack = (r: unknown) => void;
const reply = (ack: unknown, r: unknown) => typeof ack === 'function' && (ack as Ack)(r);

function handleAct(g: Game, who: Identity, msg: Record<string, unknown>): ActionResult {
  if (who.kind === 'host') {
    switch (msg.type) {
      case 'setSettings':
        return g.configure(
          msg.maxPlayers === undefined ? g.maxPlayers : Number(msg.maxPlayers),
          msg.impostors === undefined ? g.impostorCount : Number(msg.impostors),
        );
      case 'kick':
        return g.kick(String(msg.id));
      case 'start':
        return g.start();
      case 'setWords':
        return g.setWords(String(msg.civil ?? ''), String(msg.impostor ?? ''));
      case 'newGame':
        return g.newGame();
      case 'interrupt':
        return g.interrupt(Number.isInteger(msg.gameIndex) ? (msg.gameIndex as number) : undefined);
      case 'keepWords':
        return g.reuseWords(Number.isInteger(msg.round) ? (msg.round as number) : undefined);
      case 'startDebrief':
        return g.startDebriefRound(Number.isInteger(msg.round) ? (msg.round as number) : undefined);
      case 'restartGame':
        return g.restartGame();
      case 'nextPlayer':
        return g.nextPlayer(Number.isInteger(msg.index) ? (msg.index as number) : undefined);
      case 'extendDebrief':
        return g.extendDebrief();
      case 'skipDebrief':
        return g.skipDebrief();
      case 'closeVote':
        return g.closeVote();
    }
  } else if (who.kind === 'player') {
    switch (msg.type) {
      case 'pickVictim':
        return g.pickVictim(who.id, typeof msg.targetId === 'string' ? msg.targetId : null);
      case 'submitClue':
        return Number.isInteger(msg.index)
          ? g.submitClue(who.id, msg.index as number, msg.text)
          : { ok: false, error: 'Requête invalide.' };
      case 'confirmVictim':
        return g.confirmVictim(who.id);
      case 'vote':
        return g.vote(who.id, typeof msg.targetId === 'string' ? msg.targetId : null);
      case 'chat':
        // Salon et session viennent du socket (session:resume) ; le moteur vérifie rôle et état du joueur.
        return g.sendChat(who.id, msg.text);
    }
  }
  return { ok: false, error: 'Action non autorisée.' };
}

io.on('connection', (socket) => {
  const detach = () => {
    const { code, who } = dataOf(socket);
    const g = code ? rooms.get(code) : undefined;
    if (!g || !who) return;
    // Ne pas écraser la connexion d'un autre onglet du même joueur.
    const others = [...(io.sockets.adapter.rooms.get(code!) ?? [])].filter((sid) => {
      const s = io.sockets.sockets.get(sid);
      const w = s && dataOf(s).who;
      return s && s.id !== socket.id && w && JSON.stringify(w) === JSON.stringify(who);
    });
    if (others.length === 0) {
      if (who.kind === 'player') g.setConnected(who.id, false);
      if (who.kind === 'host') g.hostConnected = false;
    }
    socket.leave(code!);
    dataOf(socket).who = undefined;
    broadcast(g);
  };

  socket.on('room:create', (msg: Record<string, unknown> | null, ack: unknown) => {
    const g = new Game(newCode());
    const r = g.configure(
      msg?.maxPlayers === undefined ? g.maxPlayers : Number(msg.maxPlayers),
      msg?.impostors === undefined ? g.impostorCount : Number(msg.impostors),
    );
    if (!r.ok) return reply(ack, r);
    rooms.set(g.code, g);
    reply(ack, { ok: true, code: g.code, adminToken: g.adminToken });
  });

  // Vérifie un code saisi à la main, sans rien révéler d'autre que l'état d'accueil.
  socket.on('room:check', (msg: Record<string, unknown> | null, ack: unknown) => {
    const g = rooms.get(normCode(msg?.code));
    if (!g) return reply(ack, { ok: false, error: 'Salon introuvable. Vérifie le code.' });
    reply(ack, { ok: true, code: g.code, status: g.joinStatus() });
  });

  socket.on('player:leave', (_msg: unknown, ack: unknown) => {
    const { code, who } = dataOf(socket);
    const g = code ? rooms.get(code) : undefined;
    if (!g || who?.kind !== 'player') return reply(ack, { ok: false, error: 'Action non autorisée.' });
    const r = g.leave(who.id);
    reply(ack, r);
    if (r.ok) commit(g);
  });

  socket.on('session:resume', (msg: Record<string, unknown>, ack: unknown) => {
    const code = normCode(msg?.code);
    const g = rooms.get(code);
    if (!g) return reply(ack, { ok: false, error: 'Salon introuvable ou expiré.' });
    if (dataOf(socket).who) detach();

    let who: Identity = { kind: 'visitor' };
    if (typeof msg.adminToken === 'string' && msg.adminToken === g.adminToken) {
      who = { kind: 'host' };
      g.hostConnected = true;
    } else if (typeof msg.playerToken === 'string') {
      const p = g.byToken(msg.playerToken);
      if (p) {
        who = { kind: 'player', id: p.id };
        p.connected = true;
      }
    }
    dataOf(socket).code = code;
    dataOf(socket).who = who;
    socket.join(code);
    g.touch();
    reply(ack, { ok: true, viewer: who.kind });
    broadcast(g);
  });

  socket.on('player:join', (msg: Record<string, unknown>, ack: unknown) => {
    const { code, who } = dataOf(socket);
    const g = code ? rooms.get(code) : undefined;
    if (!g || !who) return reply(ack, { ok: false, error: 'Salon non rejoint.' });
    if (who.kind !== 'visitor') return reply(ack, { ok: false, error: 'Déjà inscrit.' });
    const r = g.join(String(msg?.name ?? ''), String(msg?.animal ?? ''));
    if (!r.ok || !r.player) return reply(ack, { ok: false, error: r.ok ? 'Erreur.' : r.error });
    dataOf(socket).who = { kind: 'player', id: r.player.id };
    reply(ack, { ok: true, token: r.player.token });
    commit(g);
  });

  socket.on('act', (msg: Record<string, unknown>, ack: unknown) => {
    const { code, who } = dataOf(socket);
    const g = code ? rooms.get(code) : undefined;
    if (!g || !who || typeof msg !== 'object' || !msg) return reply(ack, { ok: false, error: 'Requête invalide.' });
    const r = handleAct(g, who, msg);
    reply(ack, r);
    if (r.ok) commit(g);
  });

  socket.on('disconnect', detach);
});

// Nettoyage des salons inactifs.
setInterval(() => {
  const limit = Date.now() - ROOM_TTL_MS;
  for (const [code, g] of rooms) {
    if (g.lastActivity < limit) {
      rooms.delete(code);
      const t = timers.get(code);
      if (t) clearTimeout(t);
      timers.delete(code);
    }
  }
}, 600_000).unref();

// Frontend (production) : un seul serveur sert tout.
const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = [path.resolve(here, '../dist'), path.resolve(here, '../../dist')].find((d) => existsSync(d));
app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
if (distDir) {
  app.use(express.static(distDir));
  app.use((_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

httpServer.listen(PORT, () => console.log(`Undercover Wen — serveur sur le port ${PORT}`));
