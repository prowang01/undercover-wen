import type { ReactNode } from 'react';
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
  /** Affiche aussi « Vivant·e » (vue organisateur). */
  statusAlways?: boolean;
  /** Cibles mises en évidence (ex. unanimité des imposteurs). */
  highlightIds?: string[];
  /** Survivants ayant confirmé leur vote (sans révéler leur cible). */
  votedIds?: string[];
}

export function Camp({ players, activeId, meId, selectedId, pickable, onPick, tag, order, statusAlways, highlightIds, votedIds }: CampProps) {
  const n = players.length;
  return (
    <div className="camp" data-count={n}>
      <div className="camp-center">
        <Fire />
      </div>
      {players.map((p, i) => {
        const angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
        const x = 50 + Math.cos(angle) * 40;
        const y = 50 + Math.sin(angle) * 38;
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
              <Animal id={p.animal} size={72} />
              {pos >= 0 && p.alive && <span className="seat-order">{pos + 1}</span>}
              {p.alive && votedIds?.includes(p.id) && (
                <span className="seat-voted" title="A voté">
                  ✓<span className="sr-only">A voté</span>
                </span>
              )}
              {!p.connected && <span className="seat-off" title="Déconnecté">⏸</span>}
            </span>
            <span className="seat-name">{p.name}</span>
            <span className="seat-tag">{tag?.(p)}</span>
            <span className="seat-status">{!p.alive ? 'Éliminé·e' : statusAlways ? 'Vivant·e' : ''}</span>
          </>
        );
        return (
          <div className="seat-slot" key={p.id} style={{ ['--x' as string]: `${x}%`, ['--y' as string]: `${y}%` }}>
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
        <Animal id={animal(a.victimId) ?? 'renard'} size={44} className="dim" />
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
          <Animal id={animal(a.eliminatedId) ?? 'renard'} size={44} className="dim" />
          <div>
            <strong>{name(a.eliminatedId)}</strong> est éliminé·e par le vote.
            <small>
              C’était {role(a.eliminatedId) === 'impostor' ? 'un imposteur' : 'un civil'}.
            </small>
          </div>
        </>
      )}
      {a.outcome === 'tie' && <div>Égalité persistante : personne n’est éliminé par le vote.</div>}
      {a.outcome === 'blank' && <div>Le vote blanc arrive en tête : personne n’est éliminé.</div>}
      {a.outcome === 'none' && <div>Aucun vote exprimé : personne n’est éliminé.</div>}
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
            {mine ? 'Donne ton indice sur Discord.' : 'Écoute son indice sur Discord.'}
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
