import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CLUE_SKIP_LABEL, MAX_CLUE_LENGTH, type ActionResult, type Announcement, type ClientState, type PublicPlayer, type Role } from '../shared/types';
import { Animal } from './animals';
import { ANIMALS } from '../shared/animals';

export const animalName = (id: string) => ANIMALS.find((a) => a.id === id)?.name ?? id;
export const roleLabel = (r: Role) => (r === 'civil' ? 'Civil' : 'Imposteur');

export const PHASE_LABEL: Record<ClientState['phase'], string> = {
  lobby: 'Salon d’attente',
  words: 'Préparation du round',
  shuffle: 'Distribution des rôles',
  discovery: 'Découverte des cartes',
  clues: 'Indices',
  victim: 'La nuit tombe…',
  debrief: 'Débrief',
  vote: 'Vote collectif',
  ended: 'Partie terminée',
};

export function Fire({ small = false }: { small?: boolean }) {
  return (
    <div className={`fire ${small ? 'fire-small' : ''}`} aria-hidden>
      <div className="fire-glow" />
      <svg viewBox="0 0 120 120" className="fire-svg">
        <path d="M20 104 L100 88 M20 88 L100 104" stroke="#6b4426" strokeWidth="9" strokeLinecap="round" />
        <g className="flame f1">
          <path d="M60 18 C74 40 92 52 88 76 C86 92 72 100 60 100 C46 100 32 92 32 76 C30 54 50 44 60 18Z" fill="#ff6a1a" />
        </g>
        <g className="flame f2">
          <path d="M60 40 C70 56 80 64 78 80 C76 92 68 98 60 98 C52 98 44 92 42 80 C40 64 54 58 60 40Z" fill="#ffa42e" />
        </g>
        <g className="flame f3">
          <path d="M60 64 C66 72 70 78 68 86 C66 94 63 96 60 96 C57 96 54 94 52 86 C50 78 56 72 60 64Z" fill="#ffe08a" />
        </g>
      </svg>
    </div>
  );
}

interface CampProps {
  players: PublicPlayer[];
  activeId?: string | null;
  meId?: string;
  selectedId?: string | null;
  /** Ids sélectionnables (affichés cliquables). */
  pickable?: string[];
  onPick?: (id: string) => void;
  tag?: (p: PublicPlayer) => ReactNode;
  order?: string[];
  /** Cibles mises en évidence (ex. unanimité des imposteurs). */
  highlightIds?: string[];
  /** Survivants ayant confirmé leur vote (sans révéler leur cible). */
  votedIds?: string[];
}

/** Position du feu dans camp-night.webp (en fraction de l’image) et taille de son emprise (px à l’échelle 1672×941). */
const IMG_W = 1672;
const IMG_H = 941;
const FIRE_Y = 0.52;
const FIRE_RX = 110;
const FIRE_RY = 90;

interface CampLayout {
  height: number;
  seatW: number;
  portrait: number;
  seats: { x: number; y: number }[];
  /** Échelle d’affichage de l’image (px d’écran par px d’image). */
  scale: number;
}

/**
 * Place les joueurs en anneaux elliptiques autour du feu de l’image.
 * L’image est affichée en `cover` ancrée sur le feu (50 % / 52 %) : le feu reste donc
 * à (W/2, 0,52·H) quelle que soit la taille, et son emprise suit l’échelle de l’image.
 */
export function computeCampLayout(W: number, n: number): CampLayout {
  const compact = W < 520;
  const seatW = compact ? 84 : 104;
  const seatH = compact ? 112 : 136;
  const portrait = compact ? 58 : 76;
  const minH = Math.max(compact ? 380 : 420, Math.ceil(W / 1.9));
  // Échelle de l’image indépendante de la hauteur : le feu garde une taille raisonnable même sur un camp haut.
  const scale = Math.max(W / IMG_W, 0.6);
  const gapX = seatW * 0.96;
  const gapY = seatH * 0.96;

  /** Anneau initial puis relaxation : les sièges se repoussent entre eux et évitent l’emprise du feu. */
  const attempt = (H: number) => {
    const s = scale;
    const cx = W / 2;
    const cy = FIRE_Y * H;
    const ex = FIRE_RX * 0.75 * s + seatW * 0.35;
    const ey = FIRE_RY * 0.85 * s + seatH * 0.35;
    const minX = seatW / 2 + 2;
    const maxX = W - seatW / 2 - 2;
    const minY = seatH / 2 + 12;
    const maxY = H - seatH / 2 - 6;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const ring = n > 8 ? 1 + (i % 2) * 0.55 : 1;
      pts.push({ x: cx + Math.cos(a) * (ex + 4) * ring * 1.25, y: cy + Math.sin(a) * (ey + 4) * ring * 1.25 });
    }
    let clean = false;
    for (let it = 0; it < 1000 && !clean; it++) {
      clean = true;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const dx = pts[j].x - pts[i].x;
          const dy = pts[j].y - pts[i].y;
          const px = gapX - Math.abs(dx);
          const py = gapY - Math.abs(dy);
          if (px > 0.5 && py > 0.5) {
            clean = false;
            if (px / gapX < py / gapY) {
              const m = (dx >= 0 ? 1 : -1) * px * 0.5;
              pts[i].x -= m; pts[j].x += m;
            } else {
              const m = (dy >= 0 ? 1 : -1) * py * 0.5;
              pts[i].y -= m; pts[j].y += m;
            }
          }
        }
      for (const p of pts) {
        const u = (p.x - cx) / ex;
        const v = (p.y - cy) / ey;
        const d = Math.hypot(u, v);
        if (d < 1) {
          clean = false;
          const k = d < 1e-6 ? 1 : 1 / d;
          p.x = cx + (d < 1e-6 ? 1 : u) * k * ex;
          p.y = cy + (d < 1e-6 ? 0 : v) * k * ey;
        }
        p.x = Math.min(maxX, Math.max(minX, p.x));
        p.y = Math.min(maxY, Math.max(minY, p.y));
      }
    }
    // Vérification finale (le recadrage aux bords peut recréer des chevauchements).
    for (let i = 0; i < n; i++) {
      if (Math.hypot((pts[i].x - cx) / ex, (pts[i].y - cy) / ey) < 0.97) { return null; }
      for (let j = i + 1; j < n; j++)
        if (Math.abs(pts[j].x - pts[i].x) < gapX - 1 && Math.abs(pts[j].y - pts[i].y) < gapY - 1) { return null; }
    }
    return pts;
  };

  let H = minH;
  let pts = attempt(H);
  if (!pts) {
    // Écran étroit : rangées au-dessus et au-dessous du feu, plus un siège de chaque côté si la place le permet.
    const ex = FIRE_RX * 0.75 * scale + seatW * 0.35;
    const ey = FIRE_RY * 0.85 * scale + seatH * 0.35;
    const perRow = Math.max(1, Math.floor((W - 4) / gapX));
    const rel: { x: number; y: number }[] = [];
    let left = n;
    const sideX = W / 2 - ex - gapX * 0.3;
    if (sideX >= seatW / 2 + 2 && left >= 2) {
      rel.push({ x: sideX, y: 0 }, { x: W - sideX, y: 0 });
      left -= 2;
    }
    for (let k = 0; left > 0 && k < 40; k++) {
      for (const dir of [-1, 1]) {
        const m = Math.min(perRow, left);
        if (m <= 0) break;
        const y = dir * (ey + seatH * 0.4 + k * gapY);
        for (let i = 0; i < m; i++) rel.push({ x: W / 2 + (i - (m - 1) / 2) * gapX, y });
        left -= m;
      }
    }
    const up = Math.max(0, ...rel.map((q) => -q.y)) + seatH / 2 + 14;
    const down = Math.max(0, ...rel.map((q) => q.y)) + seatH / 2 + 10;
    H = Math.max(minH, Math.ceil(up / FIRE_Y), Math.ceil(down / (1 - FIRE_Y)));
    pts = rel.map((q) => ({ x: q.x, y: FIRE_Y * H + q.y }));
  }
  const cy = FIRE_Y * H;
  // Ordre de lecture : tour du feu dans le sens horaire, depuis le haut.
  const ang = (q: { x: number; y: number }) => (Math.atan2(q.y - cy, q.x - W / 2) + Math.PI / 2 + 4 * Math.PI + 1e-6) % (2 * Math.PI);
  const seats = pts.slice().sort((p, q) => ang(p) - ang(q));
  return { height: H, seatW, portrait, seats, scale };
}

const EDGE_TOP = '#0d1534';
const EDGE_BOTTOM = '#1b1425';
/** Image à l’échelle fixe, feu calé sur (50 %, FIRE_Y·H) ; au-delà des bords, teintes de l’image fondues. */
function campBackground(l: CampLayout) {
  const w = Math.round(IMG_W * l.scale);
  const h = Math.round(IMG_H * l.scale);
  const top = Math.round(FIRE_Y * l.height - FIRE_Y * h);
  const f = 80;
  return {
    backgroundImage: [
      `linear-gradient(to bottom, ${EDGE_TOP}, transparent)`,
      `linear-gradient(to top, ${EDGE_BOTTOM}, transparent)`,
      `url('/assets/wen-cartoon/web/camp-night.webp')`,
      `linear-gradient(to bottom, ${EDGE_TOP} ${top + 20}px, ${EDGE_BOTTOM} ${top + h - 20}px)`,
    ].join(','),
    backgroundSize: `100% ${f}px, 100% ${f}px, ${w}px ${h}px, 100% 100%`,
    backgroundPosition: `0 ${top}px, 0 ${top + h - f}px, 50% ${top}px, 0 0`,
    backgroundRepeat: 'no-repeat',
  } as const;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(Math.round(el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** « 4 en jeu · 1 éliminé » : participants de la partie uniquement ; un déconnecté vivant reste en jeu. */
export function campSummary(players: PublicPlayer[]): string {
  const out = players.filter((p) => !p.alive).length;
  return `${players.length - out} en jeu · ${out} éliminé${out > 1 ? 's' : ''}`;
}

export function Camp({ players, activeId, meId, selectedId, pickable, onPick, tag, order, highlightIds, votedIds }: CampProps) {
  const n = players.length;
  const [ref, width] = useWidth<HTMLDivElement>();
  const layout = useMemo(() => computeCampLayout(width || 340, n), [width, n]);
  return (
    <>
    <p className="camp-count" role="status">{campSummary(players)}</p>
    <div className="camp" data-count={n} ref={ref} style={{ height: layout.height, ['--sw' as string]: `${layout.seatW}px` }}>
      <div className="camp-bg" style={campBackground(layout)} aria-hidden />
      {players.map((p, i) => {
        const { x, y } = layout.seats[i] ?? { x: 0, y: 0 };
        const clickable = !!onPick && pickable?.includes(p.id);
        const pos = order ? order.indexOf(p.id) : -1;
        const cls = [
          'seat',
          p.alive ? '' : 'dead',
          activeId === p.id ? 'active' : '',
          selectedId === p.id ? 'selected' : '',
          highlightIds?.includes(p.id) ? 'unanimous' : '',
          clickable ? 'clickable' : '',
          meId === p.id ? 'me' : '',
          p.connected ? '' : 'offline',
        ].join(' ');
        const inner = (
          <>
            <span className="seat-portrait">
              <Animal id={p.animal} size={layout.portrait} eliminated={!p.alive} connected={p.connected} />
              {pos >= 0 && <span className="seat-order" title={`Passage n° ${pos + 1}`}>{pos + 1}</span>}
              {p.alive && votedIds?.includes(p.id) && (
                <span className="seat-voted" title="A voté">
                  ✓<span className="sr-only">A voté</span>
                </span>
              )}
            </span>
            <span className="seat-name">{p.name}</span>
            <span className="seat-tag">{tag?.(p)}</span>
            <span className="seat-status">
              {!p.alive && <span>Éliminé·e</span>}
              {!p.connected && <span className="seat-offline-label">Hors ligne</span>}
            </span>
          </>
        );
        return (
          <div className="seat-slot" key={p.id} style={{ left: x, top: y }}>
            {clickable ? (
              <button type="button" className={cls} onClick={() => onPick?.(p.id)}>
                {inner}
              </button>
            ) : (
              <div className={cls}>{inner}</div>
            )}
          </div>
        );
      })}
    </div>
    </>
  );
}

export function Countdown({ deadline, now, total }: { deadline: number | null; now: number; total?: number }) {
  if (deadline === null) return null;
  const ms = Math.max(0, deadline - now);
  const s = Math.ceil(ms / 1000);
  const label = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const pct = total ? Math.min(100, (ms / total) * 100) : null;
  return (
    <div className={`countdown ${s <= 5 ? 'urgent' : ''}`} role="timer" aria-live="off">
      <span className="countdown-num">{label}</span>
      {pct !== null && (
        <span className="countdown-bar">
          <span style={{ width: `${pct}%` }} />
        </span>
      )}
    </div>
  );
}

export function AnnouncementBanner({ a, players }: { a: Announcement | null; players: PublicPlayer[] }) {
  if (!a) return null;
  const name = (id?: string) => players.find((p) => p.id === id)?.name ?? '?';
  const animal = (id?: string) => players.find((p) => p.id === id)?.animal;
  const role = (id?: string) => players.find((p) => p.id === id)?.revealedRole;
  if (a.kind === 'victim') {
    return (
      <div className="banner banner-night">
        <Animal id={animal(a.victimId) ?? 'renard'} size={44} eliminated />
        <div>
          <strong>{name(a.victimId)}</strong> a été éliminé·e cette nuit.
        </div>
      </div>
    );
  }
  const tallyEntries = Object.entries(a.tally).sort((x, y) => y[1] - x[1]);
  return (
    <div className="banner banner-vote">
      {a.outcome === 'eliminated' && (
        <>
          <Animal id={animal(a.eliminatedId) ?? 'renard'} size={44} eliminated />
          <div>
            <strong>{name(a.eliminatedId)}</strong> est éliminé·e par le vote.
            <small>
              C’était <span className={`rolechip ${role(a.eliminatedId)}`}>{role(a.eliminatedId) === 'impostor' ? 'un imposteur' : 'un civil'}</span>.
            </small>
          </div>
        </>
      )}
      {a.outcome === 'tie' && <div>Égalité en tête : personne n’est éliminé par le vote.</div>}
      {a.outcome === 'blank' && <div>Le vote blanc arrive en tête : personne n’est éliminé.</div>}
      {a.outcome === 'none' && <div>Aucun vote contre un joueur : personne n’est éliminé.</div>}
      {tallyEntries.length > 0 && (
        <small className="tally">
          {tallyEntries.map(([id, n]) => `${name(id)} : ${n}`).join(' · ')}
        </small>
      )}
      <small className="tally">
        Votes blancs : {a.blank} · Absences de vote : {a.absent}
      </small>
    </div>
  );
}

export function CopyButton({ text, label, className = 'btn btn-ghost' }: { text: string; label: string; className?: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Copie ce lien :', text);
    }
  };
  return (
    <button type="button" className={className} onClick={copy}>
      {label}
    </button>
  );
}

/** Joueur actuel + progression, identique sur tous les écrans pendant les indices. */
export function CurrentSpeaker({ state, meId }: { state: ClientState; meId?: string }) {
  const total = state.order.length;
  const id = state.order[state.currentIdx];
  const p = state.players.find((x) => x.id === id);
  if (!p) {
    return (
      <div className="speaker done" aria-live="polite">
        <div>
          <small className="speaker-progress">Indices {total} / {total}</small>
          <strong className="speaker-name">Tous les indices ont été donnés.</strong>
          <span className="speaker-msg">L’organisateur lance la suite.</span>
        </div>
      </div>
    );
  }
  const mine = meId === id;
  return (
    <div className={`speaker ${mine ? 'mine' : ''}`} aria-live="polite">
      <Animal id={p.animal} size={84} />
      <div>
        <small className="speaker-progress">Indice {state.currentIdx + 1} / {total}</small>
        <strong className="speaker-name">{mine ? 'C’est ton tour !' : `Au tour de ${p.name}`}</strong>
        {meId !== undefined && (
          <span className="speaker-msg">
            {mine ? 'Donne ton indice sur Discord, puis saisis-le ci-dessous.' : 'Écoute son indice sur Discord.'}
          </span>
        )}
      </div>
    </div>
  );
}

/** Mise en scène du mélange : cartes retournées, sans aucune information réelle. */
export function ShuffleDeck() {
  return (
    <div className="shuffle" role="status">
      <div className="shuffle-deck" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="card-back" style={{ ['--i' as string]: i }}>
            <svg viewBox="0 0 40 56" width="26" height="36">
              <path d="M20 8c3 6 9 9 9 18a9 9 0 0 1-18 0c0-5 3-6 4-11 2 1 4 3 5-7z" fill="#ff8a2b" />
            </svg>
          </span>
        ))}
      </div>
      <p className="shuffle-text">Distribution des rôles…</p>
    </div>
  );
}

/** Phases où l'ordre de passage de la manche reste affiché autour du camp. */
export const ORDER_PHASES: ClientState['phase'][] = ['clues', 'victim', 'debrief', 'vote'];

/** Saisie de l'indice par le joueur dont c'est le tour : un seul envoi par tour. */
export function ClueForm({ state, act }: { state: ClientState; act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult> }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const idx = state.currentIdx;
  const trimmed = text.trim();
  const send = async () => {
    if (lock.current) return;
    if (!trimmed) return setError('Écris ton indice avant de l’envoyer.');
    if ([...trimmed].length > MAX_CLUE_LENGTH) return setError(`Indice trop long (${MAX_CLUE_LENGTH} caractères maximum).`);
    lock.current = true;
    setBusy(true);
    const r = await act('submitClue', { index: idx, text });
    lock.current = false;
    setBusy(false);
    if (r.ok) {
      setText('');
      setError('');
    } else setError(r.error);
  };
  return (
    <form
      className="clue-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="field">
        <span>Ton indice</span>
        <input
          value={text}
          maxLength={MAX_CLUE_LENGTH}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          enterKeyHint="send"
          aria-invalid={!!error}
          autoFocus
        />
      </label>
      <small className="muted">{[...text].length} / {MAX_CLUE_LENGTH}</small>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary big" disabled={busy || !trimmed}>
        {busy ? 'Envoi…' : 'Envoyer mon indice'}
      </button>
    </form>
  );
}

/** Résumé public des indices : manche actuelle ouverte, anciennes manches repliables. */
export function ClueHistory({ state }: { state: ClientState }) {
  const log = state.clueLog;
  if (log.length === 0) return null;
  const latest = log.length - 1;
  const live = state.phase === 'clues';
  return (
    <section className="panel clue-history" aria-label="Indices de la partie">
      <h3>Indices</h3>
      {[...log.keys()].reverse().map((i) => {
        const r = log[i];
        const current = i === latest;
        return (
          <details key={`${r.round}-${i}`} open={current} className="clue-round">
            <summary>
              Manche {r.round}{r.debriefOnly ? ' — débrief et vote' : ''}
              {current && state.phase !== 'words' ? ' · en cours' : ''}
            </summary>
            {r.debriefOnly ? (
              <p className="muted">Débrief et vote uniquement — aucun indice prévu</p>
            ) : (
            <ol className="clue-list">
              {r.entries.map((e, n) => {
                const active = current && live && n === state.currentIdx;
                const pending = e.clue === null && e.skip === null;
                const cls = active ? 'now' : pending ? 'todo' : e.skip ? 'skipped' : 'done';
                return (
                  <li key={e.playerId} className={cls} aria-current={active ? 'step' : undefined}>
                    <span className="clue-n">{n + 1}</span>
                    <Animal id={e.animal} size={32} />
                    <span className="clue-who">{e.name}</span>
                    <span className="clue-text">
                      {e.clue !== null ? e.clue : e.skip ? CLUE_SKIP_LABEL[e.skip] : active ? 'Joue en ce moment…' : 'À venir'}
                    </span>
                  </li>
                );
              })}
            </ol>
            )}
          </details>
        );
      })}
    </section>
  );
}

/** Rappel visible pendant le débrief et le vote d'une manche sans indices. */
export function DebriefOnlyNote({ state }: { state: ClientState }) {
  if (!state.debriefOnly) return null;
  return <p className="callout" role="status">Manche {state.round} — Débrief et vote uniquement</p>;
}

/**
 * Écran de partie : une seule instance de chaque bloc, disposition par CSS (grille).
 * PC : interactions + historique à gauche (défilement propre), camp à droite.
 * Étroit : interactions, camp, barre de vote, puis historique.
 */
export function GameLayout({ main, camp, dock, history }: { main: ReactNode; camp: ReactNode; dock?: ReactNode; history?: ReactNode }) {
  return (
    <div className="game-grid">
      <div className="game-main">{main}</div>
      <div className="game-camp">{camp}</div>
      {dock && <div className="game-dock">{dock}</div>}
      <div className="game-history">{history}</div>
    </div>
  );
}
