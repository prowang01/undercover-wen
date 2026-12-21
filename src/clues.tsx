import { useRef, useState } from 'react';
import { type CLUE_SKIP_LABEL, MAX_CLUE_LENGTH, type ActionResult, type ClientState } from '../shared/types';
import { Animal } from './animals';

/** Libellés courts affichés dans le carnet (présentation seule : les données gardent CLUE_SKIP_LABEL). */
const CLUE_SKIP_SHORT: Record<keyof typeof CLUE_SKIP_LABEL, string> = { timeout: 'Temps écoulé', host: 'Tour passé' };

/** Joueur actuel + progression, identique sur tous les écrans pendant les indices. */
export function CurrentSpeaker({ state, meId }: { state: ClientState; meId?: string }) {
  const total = state.order.length;
  const id = state.order[state.currentIdx];
  const p = state.players.find((x) => x.id === id);
  if (!p) {
    return (
      <div className="speaker done" aria-live="polite">
        <div>
          <small className="speaker-progress">
            Indices {total} / {total}
          </small>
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
        <strong className="speaker-name">
          {mine ? 'C’est ton tour !' : `Au tour de ${p.name}`}{' '}
          <span className="speaker-progress">
            Indice {state.currentIdx + 1} / {total}
          </span>
        </strong>
        {meId !== undefined && (
          <span className="speaker-msg">
            {mine ? 'Donne ton indice sur Discord, puis saisis-le ci-dessous.' : 'Écoute son indice sur Discord.'}
          </span>
        )}
      </div>
    </div>
  );
}

/** Phases où l'ordre de passage de la manche reste affiché autour du camp. */
export const ORDER_PHASES: ClientState['phase'][] = ['clues', 'victim', 'debrief', 'vote'];

/** Saisie de l'indice par le joueur dont c'est le tour : un seul envoi par tour. */
export function ClueForm({
  state,
  act,
}: {
  state: ClientState;
  act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult>;
}) {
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
      <small className="muted clue-count">
        {[...text].length} / {MAX_CLUE_LENGTH}
      </small>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Carnet public des indices : manche actuelle ouverte, anciennes manches repliables, défilement interne. */
export function ClueHistory({ state }: { state: ClientState }) {
  const log = state.clueLog;
  const latest = log.length - 1;
  const live = state.phase === 'clues';
  // Fin de partie (victoire ou interruption) : la dernière manche est close, plus rien n’est « en cours » ni « à venir ».
  const ended = state.phase === 'ended';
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
                Manche {r.round}
                {r.debriefOnly ? ' — débrief et vote' : ''}
                {current && ended ? ' · terminée' : current && state.phase !== 'words' ? ' · en cours' : ''}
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
                          {e.clue !== null
                            ? e.clue
                            : e.skip
                              ? CLUE_SKIP_SHORT[e.skip]
                              : active
                                ? 'En cours'
                                : ended
                                  ? 'Non joué'
                                  : 'À venir'}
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
  return (
    <p className="callout" role="status">
      Manche {state.round} — Débrief et vote uniquement
    </p>
  );
}
