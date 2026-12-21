import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Announcement, ClientState, PublicPlayer, Role } from '../shared/types';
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
              C’était{' '}
              <span className={`rolechip ${role(a.eliminatedId)}`}>
                {role(a.eliminatedId) === 'impostor' ? 'un imposteur' : 'un civil'}
              </span>
              .
            </small>
          </div>
        </>
      )}
      {a.outcome === 'tie' && <div>Égalité en tête : personne n’est éliminé par le vote.</div>}
      {a.outcome === 'blank' && <div>Le vote blanc arrive en tête : personne n’est éliminé.</div>}
      {a.outcome === 'none' && <div>Aucun vote contre un joueur : personne n’est éliminé.</div>}
      {tallyEntries.length > 0 && <small className="tally">{tallyEntries.map(([id, n]) => `${name(id)} : ${n}`).join(' · ')}</small>}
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

export type GameTab = 'camp' | 'clues' | 'players';
const TABS: [GameTab, string][] = [
  ['camp', 'Camp'],
  ['clues', 'Indices'],
  ['players', 'Joueurs'],
];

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
  /** Chat privé ouvert (imposteurs) : PC colonne droite au-dessus du carnet, téléphone tiroir depuis le bas. */
  chat?: ReactNode;
}

/**
 * Écran de partie : une seule instance de chaque bloc, disposition par CSS (grille).
 * PC : colonne gauche (action compacte + camp), colonne droite (profil + carnet). Téléphone : bandeau,
 * onglets Camp / Indices / Joueurs (vues locales, aucune action serveur) et zone d’action en bas.
 */
export function GameLayout({ profile, main, camp, history, roster, side, autoTab, chat }: GameLayoutProps) {
  const [tab, setTab] = useState<GameTab>('camp');
  useEffect(() => {
    if (autoTab) setTab('players');
  }, [autoTab]);
  // Téléphone : le tiroir du chat se pose au-dessus de la barre d'action (position réelle, même quand elle grandit),
  // pour ne jamais masquer le chrono, la saisie d'indice ni les boutons de confirmation.
  const grid = useRef<HTMLDivElement>(null);
  const chatOpen = !!chat;
  useEffect(() => {
    const el = grid.current;
    const dock = el?.querySelector<HTMLElement>('.game-main');
    if (!chatOpen || !el || !dock) return;
    const update = () =>
      el.style.setProperty('--dock-space', `${Math.max(0, Math.round(window.innerHeight - dock.getBoundingClientRect().top))}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(dock);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [chatOpen]);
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
    <div className="game-grid" ref={grid} data-tab={tab} data-chat={chat ? 'open' : undefined}>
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
        <div className="game-camp" id="panel-camp" data-panel="camp" role="tabpanel" aria-labelledby="tab-camp">
          {camp}
        </div>
      </div>
      <div className="game-right">
        <div className="game-profile">{profile}</div>
        {chat && <div className="game-chat">{chat}</div>}
        <div className="game-history" id="panel-clues" data-panel="clues" role="tabpanel" aria-labelledby="tab-clues">
          {history}
        </div>
        <div className="game-players" id="panel-players" data-panel="players" role="tabpanel" aria-labelledby="tab-players">
          <div className="game-roster">{roster}</div>
          {side && <div className="game-side">{side}</div>}
        </div>
      </div>
    </div>
  );
}
