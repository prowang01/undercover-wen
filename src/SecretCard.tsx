import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ClientState, PublicPlayer } from '../shared/types';
import { Animal } from './animals';

/** Bouton « Ma carte » + fenêtre modale. La carte n'est accessible qu'une fois le rôle communiqué par le serveur. */
export function SecretCard({
  state,
  open,
  startRevealed,
  onOpen,
  onClose,
}: {
  state: ClientState;
  open: boolean;
  startRevealed: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const me = state.me!;
  const btn = useRef<HTMLButtonElement>(null);
  const available = !!me.role;
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="btn btn-primary card-btn"
        disabled={!available}
        title={available ? undefined : 'Disponible après la distribution des rôles'}
        aria-haspopup="dialog"
        onClick={onOpen}
      >
        Ma carte
      </button>
      {open && available && <CardModal state={state} startRevealed={startRevealed} onClose={onClose} returnFocus={btn} />}
    </>
  );
}

/** Taille du mot selon sa longueur (le texte reste entier et passe à la ligne). */
function wordSize(w: string) {
  const len = [...w].length;
  return len <= 8 ? 'w-xl' : len <= 12 ? 'w-l' : len <= 18 ? 'w-m' : 'w-s';
}

/** Fond de carte local : WebP, puis PNG d’origine, puis rien (le fond sombre du CSS reste lisible). */
function CardArt({ name }: { name: string }) {
  const [stage, setStage] = useState(0);
  if (stage > 1) return null;
  return (
    <img
      className="card-art"
      alt=""
      draggable={false}
      decoding="async"
      src={stage === 0 ? `/assets/wen-cards/web/${name}.webp` : `/assets/wen-cards/${name}.png`}
      onError={() => setStage((s) => s + 1)}
    />
  );
}

function CardModal({
  state,
  startRevealed,
  onClose,
  returnFocus,
}: {
  state: ClientState;
  startRevealed: boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const me = state.me!;
  const mePub = state.players.find((p) => p.id === me.id)!;
  const [revealed, setRevealed] = useState(startRevealed);
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Focus : entrée sur la croix, piège clavier dans la fenêtre, fond inerte, retour au bouton à la fermeture.
  useEffect(() => {
    const app = document.querySelector('.app');
    app?.setAttribute('inert', '');
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === 'Tab' && dialog.current) {
        const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const cur = document.activeElement as HTMLElement | null;
        if (!cur || !dialog.current.contains(cur)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && cur === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && cur === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const back = returnFocus.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      app?.removeAttribute('inert');
      back?.focus();
    };
  }, [returnFocus]);

  const mates = me.teammates.map((id) => state.players.find((p) => p.id === id)).filter((p): p is PublicPlayer => !!p);
  const roleText = me.role === 'civil' ? 'CIVIL' : 'IMPOSTEUR';
  return createPortal(
    <div
      className="card-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="card-title">
        <div className="card-top">
          <h2 id="card-title">Ta carte secrète</h2>
          <button ref={closeBtn} type="button" className="card-close" aria-label="Fermer la carte" onClick={onClose}>
            ×
          </button>
        </div>
        <div className={`card3d ${revealed ? 'revealed' : ''}`} onClick={() => setRevealed((r) => !r)}>
          <div className="card-inner">
            <div className="card-face face-front" aria-hidden={revealed}>
              <span className="card-fallback" aria-hidden>
                UNDERCOVER WEN
              </span>
              <CardArt name="card-back" />
              <span className="sr-only">Dos de la carte. Touche la carte pour la retourner.</span>
            </div>
            <div className={`card-face face-back ${me.role}`} aria-hidden={!revealed}>
              <CardArt name={me.role === 'impostor' ? 'card-impostor' : 'card-civil'} />
              <div className={`card-role ${me.role}`}>{roleText}</div>
              <div className="card-avatar">
                <Animal id={mePub.animal} size={100} className="bare" />
              </div>
              <div className="card-wordlabel">TON MOT</div>
              <div className="card-wordbox">
                {me.word ? (
                  <div className={`card-word ${wordSize(me.word)}`}>{me.word}</div>
                ) : (
                  <div className="card-word-wait">Mot du prochain round à venir…</div>
                )}
              </div>
            </div>
          </div>
        </div>
        {revealed && me.role === 'impostor' && (
          <div className="card-mates-panel">
            {mates.length === 0 ? (
              <p className="card-alone">Tu es le seul imposteur</p>
            ) : (
              <>
                <h3>Coéquipiers</h3>
                <ul className="mates-list">
                  {mates.map((m) => (
                    <li key={m.id} className={m.alive ? '' : 'dead'}>
                      <Animal id={m.animal} size={32} eliminated={!m.alive} connected={m.connected} />
                      <span className="mate-name">{m.name}</span>
                      <small>{m.alive ? 'en vie' : 'éliminé·e'}</small>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <button type="button" className="btn card-flip" aria-pressed={revealed} onClick={() => setRevealed((r) => !r)}>
          {revealed ? 'Cacher ma carte' : 'Retourner ma carte'}
        </button>
        <p className="card-note">Visible uniquement par toi</p>
        <span className="sr-only" aria-live="polite">
          {revealed ? `Tu es ${roleText.toLowerCase()}. Ton mot : ${me.word ?? 'à venir'}.` : ''}
        </span>
      </div>
    </div>,
    document.body,
  );
}
