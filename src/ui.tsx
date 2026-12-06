import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CLUE_SKIP_LABEL, MAX_CLUE_LENGTH, type ActionResult, type Announcement, type ClientState, type PublicPlayer, type Role } from '../shared/types';
import { Animal } from './animals';
import { ANIMALS } from '../shared/animals';

/** Libellés courts affichés dans le carnet (présentation seule : les données gardent CLUE_SKIP_LABEL). */
const CLUE_SKIP_SHORT: Record<keyof typeof CLUE_SKIP_LABEL, string> = { timeout: 'Temps écoulé', host: 'Tour passé' };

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

/** Téléphone / fenêtre basse : disposition à onglets (mêmes seuils que le CSS de .game-grid). */
export const PHONE_QUERY = '(max-width: 979px), (max-height: 559px)';

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return match;
}

/** Foyer de camp-night.webp : fraction de l’image (le décor est en `cover` ancré sur le foyer) et emprise en px d’image (1672×941). */
const IMG_W = 1672;
const IMG_H = 941;
const FIRE_Y = 0.52;
const FIRE_RX = 110;
const FIRE_RY = 90;

export interface CampLayout {
  seatW: number;
  portrait: number;
  /** Taille de police (px) des pseudos ; tags et statuts en dérivent. */
  fs: number;
  /** Position (centre) de chaque siège, dans l’ordre des joueurs. */
  seats: { x: number; y: number }[];
  /** Vrai si le placement en anneaux n’a pas pu éviter tout recouvrement (repli en grille). */
  grid: boolean;
}

export interface CampLayoutOptions {
  /** Téléphone : pas de tag ni de libellé de statut sous le pseudo. */
  compact: boolean;
  /** Longueur du pseudo de chaque joueur (réserve de lignes par siège). */
  nameLens: number[];
  /** Lignes de libellé de statut à réserver (0, 1 ou 2). */
  statusLines: number;
}

function seatDims(k: number, o: CampLayoutOptions) {
  const portrait = Math.max(o.compact ? 34 : 40, Math.round((o.compact ? 50 : 64) * k));
  const fs = Math.max(11, Math.round(13 * k));
  const seatW = Math.max(portrait + 22, Math.round((o.compact ? 78 : 94) * k), o.compact ? 0 : 84);
  const cpl = Math.max(4, Math.floor((seatW - 12) / (fs * 0.72)));
  const base = portrait * 1.12 + 12 + (o.compact ? 0 : Math.max(fs * 1.3, 22) + o.statusLines * fs);
  const heights = o.nameLens.map((len) => Math.round(base + Math.min(4, Math.max(1, Math.ceil(len / cpl))) * fs * 1.2));
  return { portrait, fs, seatW, heights };
}

/**
 * Place les joueurs en anneaux elliptiques autour du foyer de l’image, dans une boîte W×H.
 * L’image est en `cover` ancrée sur (50 %, FIRE_Y) : le foyer reste à (W/2, FIRE_Y·H) quelle que soit la taille.
 * La taille des sièges décroît par paliers jusqu’à ce que tout tienne sans recouvrement ni débordement
 * (la hauteur de chaque siège dépend du nombre de lignes de son pseudo) ; en dernier recours, grille régulière.
 */
export function computeCampLayout(W: number, H: number, n: number, o: CampLayoutOptions): CampLayout {
  const fireScale = Math.max(W / IMG_W, H / IMG_H);
  const cx = W / 2;
  const cy = FIRE_Y * H;

  const attempt = (d: ReturnType<typeof seatDims>) => {
    const { seatW, heights } = d;
    const hAvg = heights.reduce((a, b) => a + b, 0) / Math.max(1, n);
    // Sur téléphone (scène haute, image agrandie), l’exclusion autour du foyer est réduite pour garder un anneau.
    const fk = o.compact ? 0.5 : 0.7;
    const ex = FIRE_RX * fk * fireScale + seatW * 0.3;
    const ey = FIRE_RY * fk * fireScale + hAvg * 0.3;
    const minX = seatW / 2 + 5;
    const maxX = W - seatW / 2 - 5;
    if (maxX < minX) return null;
    const lo = (i: number) => heights[i] / 2 + 9; // marge : joueur actif agrandi, pastille de numéro, halo
    const pts: { x: number; y: number }[] = [];
    // Ellipse cible : occupe l’espace réellement disponible autour du foyer (sans étirer les sièges, ni dépasser un rapport 2:1).
    const hMax = Math.max(...heights);
    const spread = n <= 6 ? 0.7 : n <= 12 ? 0.78 : 0.95;
    const ryT = Math.max(ey + 4, (Math.min(cy, H - cy) - hMax / 2 - 12) * spread);
    const rxT = Math.max(ex + 4, Math.min(W / 2 - seatW / 2 - 8, ryT * 1.8) * spread);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const ring = n > 8 ? (i % 2 ? 0.72 : 1) : 1;
      pts.push({ x: cx + Math.cos(a) * Math.max(ex + 4, rxT * ring), y: cy + Math.sin(a) * Math.max(ey + 4, ryT * ring) });
    }
    let clean = false;
    for (let it = 0; it < 1200 && !clean; it++) {
      clean = true;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const gapX = seatW * 0.98;
          const gapY = ((heights[i] + heights[j]) / 2) * 0.98;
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
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const u = (p.x - cx) / ex;
        const v = (p.y - cy) / ey;
        const dist = Math.hypot(u, v);
        if (dist < 1) {
          clean = false;
          const kk = dist < 1e-6 ? 1 : 1 / dist;
          p.x = cx + (dist < 1e-6 ? 1 : u) * kk * ex;
          p.y = cy + (dist < 1e-6 ? 0 : v) * kk * ey;
        }
        p.x = Math.min(maxX, Math.max(minX, p.x));
        p.y = Math.min(H - lo(i), Math.max(lo(i), p.y));
        if (H - lo(i) < lo(i)) return null;
      }
    }
    // Vérification finale (le recadrage aux bords peut recréer des chevauchements).
    for (let i = 0; i < n; i++) {
      if (Math.hypot((pts[i].x - cx) / ex, (pts[i].y - cy) / ey) < 0.97) return null;
      for (let j = i + 1; j < n; j++)
        if (Math.abs(pts[j].x - pts[i].x) < seatW * 0.98 - 1 && Math.abs(pts[j].y - pts[i].y) < ((heights[i] + heights[j]) / 2) * 0.98 - 1) return null;
    }
    return pts;
  };

  const kMin = 0.5;
  let d = seatDims(1, o);
  let pts: { x: number; y: number }[] | null = null;
  for (let k = 1; k >= kMin - 1e-9; k -= 0.05) {
    d = seatDims(k, o);
    pts = attempt(d);
    if (pts) break;
  }
  let grid = false;
  if (!pts) {
    // Repli : grille régulière centrée, sans tenir compte du foyer.
    grid = true;
    d = seatDims(kMin, o);
    const perRow = Math.max(1, Math.floor(W / (d.seatW + 2)));
    const rows = Math.ceil(n / perRow);
    const rowH = Math.min(Math.max(...d.heights) + 2, (H - 8) / Math.max(1, rows));
    pts = [];
    for (let r = 0; r < rows; r++) {
      const m = Math.min(perRow, n - r * perRow);
      for (let i = 0; i < m; i++) pts.push({ x: W / 2 + (i - (m - 1) / 2) * (d.seatW + 2), y: H / 2 + (r - (rows - 1) / 2) * rowH });
    }
  }
  return { seatW: d.seatW, portrait: d.portrait, fs: d.fs, seats: pts, grid };
}

/** Taille réelle (clientWidth × clientHeight) d’un élément, suivie par ResizeObserver. */
function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

/** « 4 en jeu · 1 éliminé » : participants de la partie uniquement ; un déconnecté vivant reste en jeu. */
export function campSummary(players: PublicPlayer[]): string {
  const out = players.filter((p) => !p.alive).length;
  return `${players.length - out} en jeu · ${out} éliminé${out > 1 ? 's' : ''}`;
}

interface SeatFlags {
  activeId?: string | null;
  meId?: string;
  selectedId?: string | null;
  highlightIds?: string[];
  clickable: boolean;
}

function seatClass(p: PublicPlayer, f: SeatFlags) {
  return [
    'seat',
    p.alive ? '' : 'dead',
    f.activeId === p.id ? 'active' : '',
    f.selectedId === p.id ? 'selected' : '',
    f.highlightIds?.includes(p.id) ? 'unanimous' : '',
    f.clickable ? 'clickable' : '',
    f.meId === p.id ? 'me' : '',
    p.connected ? '' : 'offline',
  ].join(' ');
}

/** Contenu d’un siège (même rendu dans le camp et dans la grille « Joueurs »). */
function SeatBody({ p, portrait, order, votedIds, tag, showTag = true }: { p: PublicPlayer; portrait: number; order?: string[]; votedIds?: string[]; tag?: CampProps['tag']; showTag?: boolean }) {
  const pos = order ? order.indexOf(p.id) : -1;
  return (
    <>
      <span className="seat-portrait">
        <Animal id={p.animal} size={portrait} eliminated={!p.alive} connected={p.connected} />
        {pos >= 0 && <span className="seat-order" title={`Passage n° ${pos + 1}`}>{pos + 1}</span>}
        {p.alive && votedIds?.includes(p.id) && (
          <span className="seat-voted" title="A voté">
            ✓<span className="sr-only">A voté</span>
          </span>
        )}
      </span>
      <span className="seat-name">{p.name}</span>
      {showTag && <span className="seat-tag">{tag?.(p)}</span>}
      {showTag && (
        <span className="seat-status">
          {!p.alive && <span>Éliminé·e</span>}
          {!p.connected && <span className="seat-offline-label">Hors ligne</span>}
        </span>
      )}
    </>
  );
}

/**
 * Camp : le décor est limité à cette zone. Sur PC, la boîte s’adapte à la hauteur ET à la largeur disponibles
 * (largeur réduite et centrée si la hauteur l’exige) ; sur téléphone, la hauteur suit la largeur et le camp est
 * une vue d’ensemble (la sélection d’une cible se fait dans l’onglet « Joueurs »).
 */
export function Camp({ players, activeId, meId, selectedId, pickable, onPick, tag, order, highlightIds, votedIds }: CampProps) {
  const n = players.length;
  const phone = useMedia(PHONE_QUERY);
  const [ref, box] = useBox<HTMLDivElement>();
  const W = box.w;
  const H = box.h;
  const nameKey = players.map((p) => [...p.name].length).join(',');
  const dead = players.some((p) => !p.alive);
  const off = players.some((p) => !p.connected);
  const statusLines = players.some((p) => !p.alive && !p.connected) ? 2 : dead || off ? 1 : 0;
  const layout = useMemo(
    () => (W > 0 && H > 0 ? computeCampLayout(W, H, n, { compact: phone, nameLens: nameKey.split(',').map(Number), statusLines }) : null),
    [W, H, n, phone, nameKey, statusLines],
  );
  // Hauteur minimale du camp sur PC (selon le nombre de joueurs) : sous ce seuil, la colonne défile au lieu de superposer.
  const stageStyle = !phone
    ? { minHeight: 280 + Math.max(0, n - 6) * 10 }
    : { height: n <= 6 ? 'clamp(340px, 100vw, 480px)' : n <= 12 ? 'clamp(440px, 130vw, 660px)' : 'clamp(600px, 190vw, 900px)' };
  return (
    <>
      <p className="camp-count" role="status">{campSummary(players)}</p>
      <div className="camp-stage" ref={ref} style={stageStyle}>
        {layout && (
          <div
            className="camp"
            data-count={n}
            data-grid={layout.grid || undefined}
            style={{ width: W, height: H, ['--sw' as string]: `${layout.seatW}px`, ['--fs' as string]: `${layout.fs}px` }}
          >
            <div className="camp-bg" aria-hidden />
            {players.map((p, i) => {
              const { x, y } = layout.seats[i] ?? { x: 0, y: 0 };
              const clickable = !phone && !!onPick && !!pickable?.includes(p.id);
              const cls = seatClass(p, { activeId, meId, selectedId, highlightIds, clickable });
              const inner = <SeatBody p={p} portrait={layout.portrait} order={order} votedIds={votedIds} tag={tag} showTag={!phone} />;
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
        )}
      </div>
    </>
  );
}

/** Grille « Joueurs » (téléphone) : deux colonnes, cibles confortables au toucher, mêmes états que le camp. */
export function RosterGrid({ players, activeId, meId, selectedId, pickable, onPick, tag, order, highlightIds, votedIds }: CampProps) {
  return (
    <section className="panel roster" aria-label="Joueurs">
      <p className="camp-count" role="status">{campSummary(players)}</p>
      <ul className="roster-grid">
        {players.map((p) => {
          const clickable = !!onPick && !!pickable?.includes(p.id);
          const cls = `${seatClass(p, { activeId, meId, selectedId, highlightIds, clickable })} roster-card`;
          const inner = <SeatBody p={p} portrait={52} order={order} votedIds={votedIds} tag={tag} />;
          return (
            <li key={p.id}>
              {clickable ? (
                <button type="button" className={cls} aria-pressed={selectedId === p.id} onClick={() => onPick?.(p.id)}>
                  {inner}
                </button>
              ) : (
                <div className={cls}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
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
      <Animal id={p.animal} size={38} connected={p.connected} />
      <div>
        <strong className="speaker-name">{mine ? 'C’est ton tour !' : `Au tour de ${p.name}`} <span className="speaker-progress">Indice {state.currentIdx + 1} / {total}</span></strong>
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
      <div className="clue-row">
        <input
          aria-label="Ton indice"
          placeholder="Ton indice"
          value={text}
          maxLength={MAX_CLUE_LENGTH}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          enterKeyHint="send"
          aria-invalid={!!error}
          autoFocus
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !trimmed}>
          {busy ? 'Envoi…' : 'Envoyer mon indice'}
        </button>
      </div>
      <small className="muted clue-count">{[...text].length} / {MAX_CLUE_LENGTH}</small>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

/** Carnet public des indices : manche actuelle ouverte, anciennes manches repliables, défilement interne. */
export function ClueHistory({ state }: { state: ClientState }) {
  const log = state.clueLog;
  const latest = log.length - 1;
  const live = state.phase === 'clues';
  return (
    <section className="panel clue-history" aria-label="Carnet d’indices">
      <h3>Carnet d’indices</h3>
      <div className="clue-scroll">
        {log.length === 0 && <p className="muted">Aucun indice pour l’instant.</p>}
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
                        <Animal id={e.animal} size={30} />
                        <span className="clue-who">{e.name}</span>
                        <span className={e.clue !== null ? 'clue-text' : 'clue-text clue-state'}>
                          {e.clue !== null ? e.clue : e.skip ? CLUE_SKIP_SHORT[e.skip] : active ? 'En cours' : 'À venir'}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}

/** Rappel visible pendant le débrief et le vote d'une manche sans indices. */
export function DebriefOnlyNote({ state }: { state: ClientState }) {
  if (!state.debriefOnly) return null;
  return <p className="callout" role="status">Manche {state.round} — Débrief et vote uniquement</p>;
}

export type GameTab = 'camp' | 'clues' | 'players';
const TABS: [GameTab, string][] = [['camp', 'Camp'], ['clues', 'Indices'], ['players', 'Joueurs']];

interface GameLayoutProps {
  /** Identité, salon, manche, accès à la carte (PC : colonne droite ; téléphone : bandeau du haut). */
  profile: ReactNode;
  /** Panneau d’action (PC : haut de la colonne gauche ; téléphone : zone fixée en bas). */
  main: ReactNode;
  camp: ReactNode;
  /** Carnet d’indices. */
  history: ReactNode;
  /** Grille « Joueurs » (téléphone uniquement). */
  roster?: ReactNode;
  /** Bloc complémentaire (liste organisateur) : PC colonne droite, téléphone onglet « Joueurs ». */
  side?: ReactNode;
  /** Clé de la phase où ce joueur doit choisir une cible (null sinon) : ouvre « Joueurs » une seule fois à l’entrée. */
  autoTab?: string | null;
}

/**
 * Écran de partie : une seule instance de chaque bloc, disposition par CSS (grille).
 * PC : colonne gauche (action compacte + camp), colonne droite (profil + carnet). Téléphone : bandeau,
 * onglets Camp / Indices / Joueurs (vues locales, aucune action serveur) et zone d’action en bas.
 */
export function GameLayout({ profile, main, camp, history, roster, side, autoTab }: GameLayoutProps) {
  const [tab, setTab] = useState<GameTab>('camp');
  useEffect(() => {
    if (autoTab) setTab('players');
  }, [autoTab]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex(([id]) => id === tab);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length][0];
    setTab(t);
    document.getElementById(`tab-${t}`)?.focus();
  };
  return (
    <div className="game-grid" data-tab={tab}>
      <div className="game-tabs" role="tablist" aria-label="Vues de la partie" onKeyDown={onKey}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={`game-tab ${tab === id ? 'on' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="game-left">
        <div className="game-main">{main}</div>
        <div className="game-camp" id="panel-camp" data-panel="camp" role="tabpanel" aria-labelledby="tab-camp">{camp}</div>
      </div>
      <div className="game-right">
        <div className="game-profile">{profile}</div>
        <div className="game-history" id="panel-clues" data-panel="clues" role="tabpanel" aria-labelledby="tab-clues">{history}</div>
        <div className="game-players" id="panel-players" data-panel="players" role="tabpanel" aria-labelledby="tab-players">
          <div className="game-roster">{roster}</div>
          {side && <div className="game-side">{side}</div>}
        </div>
      </div>
    </div>
  );
}
