import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PublicPlayer } from '../shared/types';
import { Animal } from './animals';
import { PHONE_QUERY, useMedia } from './ui';
import { CAMP_BG, EVENT_TITLE } from './theme';
import { WenLogo } from './brand';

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

/**
 * Foyer du décor (camp classique et camp de Noël : même image 1672×941, même foyer) : fraction de l’image
 * (le décor est en `cover` ancré sur le foyer) et emprise en px d’image.
 */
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

  const attempt = (d: ReturnType<typeof seatDims>, inner: number, turn: number) => {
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
      const a = ((i + turn) / n) * Math.PI * 2 - Math.PI / 2;
      const ring = n > 8 ? (i % 2 ? inner : 1) : 1;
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
              pts[i].x -= m;
              pts[j].x += m;
            } else {
              const m = (dy >= 0 ? 1 : -1) * py * 0.5;
              pts[i].y -= m;
              pts[j].y += m;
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
        if (Math.abs(pts[j].x - pts[i].x) < seatW * 0.98 - 1 && Math.abs(pts[j].y - pts[i].y) < ((heights[i] + heights[j]) / 2) * 0.98 - 1)
          return null;
    }
    return pts;
  };

  // Disposition initiale [rayon de l’anneau intérieur, décalage angulaire en sièges]. Au-delà de 20 joueurs, un seul
  // départ ne converge pas toujours sans recouvrement : deux autres sont essayés avant de réduire les sièges.
  // Jusqu’à 20 joueurs, le placement est inchangé.
  const starts: [number, number][] =
    n > 20
      ? [
          [0.72, 0],
          [0.62, 0],
          [0.82, 0.5],
        ]
      : [[0.72, 0]];
  const kMin = 0.5;
  let d = seatDims(1, o);
  let pts: { x: number; y: number }[] | null = null;
  for (let k = 1; k >= kMin - 1e-9 && !pts; k -= 0.05) {
    d = seatDims(k, o);
    for (const [inner, turn] of starts) {
      pts = attempt(d, inner, turn);
      if (pts) break;
    }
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
function SeatBody({
  p,
  portrait,
  order,
  votedIds,
  tag,
  showTag = true,
}: {
  p: PublicPlayer;
  portrait: number;
  order?: string[];
  votedIds?: string[];
  tag?: CampProps['tag'];
  showTag?: boolean;
}) {
  const pos = order ? order.indexOf(p.id) : -1;
  return (
    <>
      <span className="seat-portrait">
        <Animal id={p.animal} size={portrait} eliminated={!p.alive} connected={p.connected} />
        {pos >= 0 && (
          <span className="seat-order" title={`Passage n° ${pos + 1}`}>
            {pos + 1}
          </span>
        )}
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
  // Au-delà de 20 joueurs, +6 px par joueur (500 px à 25) pour garder l’anneau autour du feu.
  const stageStyle = !phone
    ? { minHeight: 280 + Math.max(0, n - 6) * 10 + Math.max(0, n - 20) * 6 }
    : { height: n <= 6 ? 'clamp(340px, 100vw, 480px)' : n <= 12 ? 'clamp(440px, 130vw, 660px)' : 'clamp(600px, 190vw, 900px)' };
  return (
    <>
      <div className="camp-head">
        {EVENT_TITLE && (
          <span className="camp-title">
            <WenLogo size={24} />
            {EVENT_TITLE}
          </span>
        )}
        <p className="camp-count" role="status">
          {campSummary(players)}
        </p>
      </div>
      <div className="camp-stage" ref={ref} style={stageStyle}>
        {layout && (
          <div
            className="camp"
            data-count={n}
            data-grid={layout.grid || undefined}
            style={{ width: W, height: H, ['--sw' as string]: `${layout.seatW}px`, ['--fs' as string]: `${layout.fs}px` }}
          >
            <div className="camp-bg" style={{ backgroundImage: `url('${CAMP_BG}')` }} aria-hidden />
            <span className="camp-orn camp-orn-tl" aria-hidden />
            <span className="camp-orn camp-orn-br" aria-hidden />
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
      <p className="camp-count" role="status">
        {campSummary(players)}
      </p>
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
