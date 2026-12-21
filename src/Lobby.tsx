import { useRef, useState } from 'react';
import { MAX_PLAYERS, type ActionResult, type ClientState } from '../shared/types';
import { Animal } from './animals';

interface Props {
  state: ClientState;
  isHost: boolean;
  act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult>;
  onLeave?: () => void;
}

/** Bloc de partage unique (organisateur et joueurs). Copie toujours l'invitation joueur, jamais le lien admin. */
export function InviteBlock({ code }: { code: string }) {
  const [status, setStatus] = useState('');
  const [manual, setManual] = useState<string | null>(null);
  const timer = useRef<number>(undefined);
  const link = `${location.origin}/r/${code}`;

  const copy = async (text: string, okMsg: string) => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setManual(null);
      setStatus(okMsg);
      timer.current = window.setTimeout(() => setStatus(''), 2500);
    } catch {
      setManual(text);
      setStatus('Copie impossible : sélectionne le texte ci-dessous et copie-le à la main.');
    }
  };

  return (
    <section className="panel invite-block" aria-labelledby="invite-title">
      <h3 id="invite-title">Inviter des joueurs</h3>
      <button
        type="button"
        className="code-btn"
        onClick={() => copy(code, 'Code copié')}
        aria-label={`Code du salon ${code.split('').join(' ')}. Copier le code`}
      >
        <span className="code-btn-code" aria-hidden="true">
          {code}
        </span>
        <span className="code-btn-hint" aria-hidden="true">
          Cliquer pour copier
        </span>
      </button>
      <button type="button" className="btn btn-primary big" onClick={() => copy(link, 'Lien copié')}>
        Copier le lien d’invitation
      </button>
      <p className={`toast ${manual ? 'fail' : ''}`} role="status" aria-live="polite">
        {status}
      </p>
      {manual && (
        <input
          className="manual-copy"
          readOnly
          value={manual}
          aria-label="Texte à copier manuellement"
          onFocus={(e) => e.currentTarget.select()}
          autoFocus
        />
      )}
      <p className="muted">Le lien permet de rejoindre directement. Le code se saisit depuis l’accueil.</p>
    </section>
  );
}

export function Lobby({ state, isHost, act, onLeave }: Props) {
  const [err, setErr] = useState('');
  const n = state.players.length;
  const maxImp = Math.max(1, Math.ceil(state.maxPlayers / 2) - 1);

  const run = async (type: string, payload: Record<string, unknown> = {}) => {
    const r = await act(type, payload);
    setErr(r.ok ? '' : r.error);
  };
  const setSettings = (maxPlayers: number, impostors: number) => run('setSettings', { maxPlayers, impostors });

  return (
    <div className="lobby">
      <InviteBlock code={state.code} />

      <section className="panel">
        <h3>Paramètres</h3>
        {isHost ? (
          <div className="settings">
            <div className="setting">
              <span>Joueurs maximum</span>
              <div className="stepper">
                <button
                  className="btn"
                  aria-label="Moins de joueurs"
                  disabled={state.maxPlayers <= Math.max(3, n)}
                  onClick={() => setSettings(state.maxPlayers - 1, state.impostorCount)}
                >
                  −
                </button>
                <strong>{state.maxPlayers}</strong>
                <button
                  className="btn"
                  aria-label="Plus de joueurs"
                  disabled={state.maxPlayers >= MAX_PLAYERS}
                  onClick={() => setSettings(state.maxPlayers + 1, state.impostorCount)}
                >
                  +
                </button>
              </div>
            </div>
            <div className="setting">
              <span>Imposteurs</span>
              <div className="stepper">
                <button
                  className="btn"
                  aria-label="Moins d’imposteurs"
                  disabled={state.impostorCount <= 1}
                  onClick={() => setSettings(state.maxPlayers, state.impostorCount - 1)}
                >
                  −
                </button>
                <strong>{state.impostorCount}</strong>
                <button
                  className="btn"
                  aria-label="Plus d’imposteurs"
                  disabled={state.impostorCount >= maxImp}
                  onClick={() => setSettings(state.maxPlayers, state.impostorCount + 1)}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="settings-ro">
            <span>
              Joueurs maximum : <strong>{state.maxPlayers}</strong>
            </span>
            <span>
              Imposteurs : <strong>{state.impostorCount}</strong>
            </span>
          </p>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
      </section>

      {/* Lancement (ou attente) avant la liste : visible sans défiler, même à 25 joueurs. */}
      {isHost ? (
        <section className="panel launch">
          <button className="btn btn-primary big" disabled={!!state.startIssue} onClick={() => run('start')}>
            Lancer la partie
          </button>
          {state.startIssue ? (
            <p className="muted" role="status">
              {state.startIssue}
            </p>
          ) : (
            <p className="muted">Tu peux lancer dès maintenant, sans attendre que le salon soit plein.</p>
          )}
        </section>
      ) : (
        <p className="wait launch" role="status">
          {state.gameIndex > 0 ? 'L’organisateur prépare une nouvelle partie.' : 'En attente du lancement par l’organisateur…'}
        </p>
      )}

      <section className="panel">
        <div className="members-head">
          <h3>Participants</h3>
          <span className="counter" aria-live="polite">
            {n} / {state.maxPlayers} joueurs
          </span>
        </div>
        {n === 0 && <p className="muted">Personne pour l’instant : partage le lien d’invitation.</p>}
        <ul className="members">
          {state.players.map((p) => {
            const mine = state.me?.id === p.id;
            return (
              <li key={p.id} className={mine ? 'mine' : ''}>
                <Animal id={p.animal} size={44} connected={p.connected} />
                <span className="member-name">
                  {p.name}
                  {mine && <small>c’est toi</small>}
                </span>
                {!p.connected && <span className="conn off">Hors ligne</span>}
                {isHost && (
                  <button className="btn btn-ghost" onClick={() => run('kick', { id: p.id })}>
                    Retirer
                  </button>
                )}
                {mine && onLeave && (
                  <button className="btn btn-ghost" onClick={onLeave}>
                    Quitter
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
