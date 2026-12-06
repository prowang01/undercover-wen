import { useState } from 'react';
import type { ActionResult, ClientState } from '../shared/types';
import { Animal } from './animals';
import { AnnouncementBanner, Camp, ClueHistory, Countdown, DebriefOnlyNote, CopyButton, CurrentSpeaker, ORDER_PHASES, PHASE_LABEL, ShuffleDeck, roleLabel } from './ui';
import { EndPanel } from './PlayerView';
import { Lobby } from './Lobby';

interface Props {
  state: ClientState;
  now: number;
  act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult>;
  adminLink: string;
}

export function HostView({ state, now, act, adminLink }: Props) {
  const host = state.host!;
  const [err, setErr] = useState('');
  const [civil, setCivil] = useState('');
  const [impostor, setImpostor] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  const [normalFor, setNormalFor] = useState(0); // manche pour laquelle « Manche normale » a été choisie
  const [pending, setPending] = useState(false);
  // Choix des mots (local à la préparation, rien n'est lancé tant que « Lancer le round » n'est pas cliqué).
  const [wordsChoice, setWordsChoice] = useState<{ round: number; mode: 'keep' | 'change' } | null>(null);
  const choice = wordsChoice?.round === state.round ? wordsChoice.mode : null;
  const reusable = host.reusableWords;
  const askWords = state.phase === 'words' && state.canDebriefOnly && normalFor === state.round && !!reusable && !choice;
  const byId = (id: string) => state.players.find((p) => p.id === id);
  const activeId = state.phase === 'clues' ? state.order[state.currentIdx] : null;

  const run = async (type: string, payload: Record<string, unknown> = {}) => {
    const r = await act(type, payload);
    setErr(r.ok ? '' : r.error);
    return r.ok;
  };

  const cluesDone = state.phase === 'clues' && state.currentIdx >= state.order.length;
  const activeName = state.phase === 'clues' ? byId(state.order[state.currentIdx])?.name : undefined;

  return (
    <div className="host-layout">
      <header className="host-bar panel">
        {state.phase !== 'lobby' && (
          <div>
            <small>Salon</small>
            <strong className="code">{state.code}</strong>
          </div>
        )}
        <div className="grow">
          <h2>
            {PHASE_LABEL[state.phase]}
            {state.round > 0 && state.phase !== 'ended' ? ` · Round ${state.round}` : ''}
          </h2>
        </div>
        {(state.phase === 'shuffle' || state.phase === 'discovery' || state.phase === 'clues' || state.phase === 'debrief' || state.phase === 'vote') && (
          <Countdown deadline={state.deadline} now={now} total={state.phase === 'vote' ? 15000 : state.phase === 'discovery' ? 10000 : state.phase === 'shuffle' ? 2800 : state.phase === 'clues' ? state.turnMs : 180000} />
        )}
      </header>

      <details className="panel options">
        <summary>Options organisateur</summary>
        <p><strong>Lien admin privé</strong> : à garder pour toi. Il te rend les commandes si tu changes d’appareil ou de navigateur.</p>
        <CopyButton text={adminLink} label="Copier mon lien admin" />
        {state.phase !== 'lobby' && state.phase !== 'ended' && (
          <div className="restart">
            {!confirmStop ? (
              <button className="btn btn-ghost" onClick={() => setConfirmStop(true)}>Terminer la partie</button>
            ) : (
              <>
                <p className="error">Terminer cette partie ? Aucun gagnant ne sera désigné.</p>
                <div className="btn-row">
                  <button className="btn btn-ghost" onClick={() => setConfirmStop(false)}>Annuler</button>
                  <button
                    className="btn btn-primary"
                    disabled={pending}
                    onClick={async () => {
                      setPending(true);
                      await run('interrupt', { gameIndex: state.gameIndex });
                      setPending(false);
                      setConfirmStop(false);
                    }}
                  >
                    Terminer la partie
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </details>

      {state.phase === 'lobby' && <Lobby state={state} isHost act={act} />}

      {state.phase !== 'lobby' && (
      <div className="host-cols">
        <section className="camp-wrap">
          <Camp
            players={state.players}
            activeId={activeId}
            order={ORDER_PHASES.includes(state.phase) ? state.order : undefined}
            statusAlways
            votedIds={state.votedIds}
            highlightIds={host.victim?.unanimous ? [host.victim.unanimous] : undefined}
            tag={(p) => (
              <span className={`rolechip ${host.roles[p.id] ?? ''}`}>
                {host.roles[p.id] ? roleLabel(host.roles[p.id]) : ''}
                {host.victim && p.alive && host.victim.tally[p.id] !== undefined && ` · ${host.victim.tally[p.id]}/${host.victim.total}`}
              </span>
            )}
          />
        </section>

        <section className="panel controls">
          <AnnouncementBanner a={state.announcement} players={state.players} />

          {(state.phase === 'debrief' || state.phase === 'vote') && <DebriefOnlyNote state={state} />}

          {state.phase === 'words' && state.canDebriefOnly && normalFor !== state.round && (
            <>
              <h3>Manche {state.round}</h3>
              <div className="btn-row">
                <button className="btn btn-primary big" onClick={() => setNormalFor(state.round)}>Manche normale</button>
                <button
                  className="btn big"
                  disabled={pending}
                  onClick={async () => {
                    setPending(true);
                    await run('startDebrief', { round: state.round });
                    setPending(false);
                  }}
                >
                  Débrief et vote uniquement
                </button>
              </div>
              <p className="muted">« Débrief et vote uniquement » : mêmes rôles et mêmes mots, sans carte, indices ni choix des imposteurs.</p>
            </>
          )}

          {askWords && reusable && (
            <>
              <h3>Manche {state.round} : mots</h3>
              <p><strong>Mot des civils :</strong> {reusable.civil}<br /><strong>Mot des imposteurs :</strong> {reusable.impostor}</p>
              <div className="btn-row">
                <button className="btn btn-primary big" onClick={() => setWordsChoice({ round: state.round, mode: 'keep' })}>Garder les mêmes mots</button>
                <button className="btn big" onClick={() => setWordsChoice({ round: state.round, mode: 'change' })}>Changer les mots</button>
              </div>
            </>
          )}

          {state.phase === 'words' && choice === 'keep' && reusable && (
            <>
              <h3>Manche {state.round} : mêmes mots</h3>
              <p><strong>Mot des civils :</strong> {reusable.civil}<br /><strong>Mot des imposteurs :</strong> {reusable.impostor}</p>
              <p className="muted">Rôles, coéquipiers et éliminations inchangés. Rien n’est distribué avant « Lancer le round ».</p>
              <button
                className="btn btn-primary big"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  await run('keepWords', { round: state.round });
                  setPending(false);
                }}
              >
                Lancer le round
              </button>
              <button className="btn btn-ghost" onClick={() => setWordsChoice(null)}>Retour au choix des mots</button>
            </>
          )}

          {state.phase === 'words' && choice !== 'keep' && !askWords && !(state.canDebriefOnly && normalFor !== state.round) && (
            <>
              <h3>Round {state.round} : nouveaux mots</h3>
              <p className="muted">
                La partie conserve les rôles et les éliminations. Seule la paire de mots change : rien n’est
                distribué avant « Lancer le round ».
              </p>
              <label className="field">
                <span>Mot des civils</span>
                <input value={civil} onChange={(e) => setCivil(e.target.value)} maxLength={40} />
              </label>
              <label className="field">
                <span>Mot des imposteurs</span>
                <input value={impostor} onChange={(e) => setImpostor(e.target.value)} maxLength={40} />
              </label>
              <button
                className="btn btn-primary big"
                disabled={!civil.trim() || !impostor.trim()}
                onClick={async () => {
                  if (await run('setWords', { civil, impostor })) {
                    setCivil('');
                    setImpostor('');
                  }
                }}
              >
                Lancer le round
              </button>
              {choice === 'change' && (
                <button className="btn btn-ghost" onClick={() => setWordsChoice(null)}>Retour au choix des mots</button>
              )}
            </>
          )}

          {state.phase === 'shuffle' && (
            <>
              <p className="callout">Distribution des rôles en cours : mise en scène du mélange, puis découverte des cartes.</p>
              <ShuffleDeck />
            </>
          )}

          {state.phase === 'discovery' && (
            <>
              <p className="callout">
                Les joueurs découvrent leur carte ({host.currentWords?.civil} / {host.currentWords?.impostor}).
                Les indices commencent automatiquement à la fin du compte à rebours.
              </p>
              <Countdown deadline={state.deadline} now={now} total={10000} />
            </>
          )}

          {state.phase === 'clues' && (
            <>
              <CurrentSpeaker state={state} />
              {cluesDone ? (
                <button className="btn btn-primary big" onClick={() => run('nextPlayer', { index: state.currentIdx })}>
                  Passer au choix des imposteurs
                </button>
              ) : (
                <button className="btn btn-primary big" onClick={() => run('nextPlayer', { index: state.currentIdx })}>
                  Passer le tour de {activeName}
                </button>
              )}
            </>
          )}

          {state.phase === 'victim' && (
            <>
              <h3>Choix secret des imposteurs</h3>
              <Countdown deadline={state.deadline} now={now} total={30000} />
              <p className="muted">
                Les imposteurs vivants doivent choisir la même cible ; sans accord à l’échéance, un civil est éliminé au hasard.
                Aucune décision à prendre : la phase se termine seule.
              </p>
              <ul className="teampicks">
                {Object.entries(host.victimPicks).map(([id, t]) => (
                  <li key={id}>
                    {byId(id)?.name} → <strong>{t ? byId(t)?.name : 'pas de choix'}</strong>
                  </li>
                ))}
              </ul>
              {host.victim?.unanimous ? (
                <p className="callout">Ils ont tous choisi {byId(host.victim.unanimous)?.name} · {host.victim.total}/{host.victim.total}</p>
              ) : (
                <p className="muted">Pas encore d’accord sur la cible.</p>
              )}
            </>
          )}

          {state.phase === 'debrief' && (
            <div className="btn-row">
              <button className="btn" onClick={() => run('extendDebrief')}>+1 min</button>
              <button className="btn btn-primary" onClick={() => run('skipDebrief')}>Passer au vote</button>
            </div>
          )}

          {state.phase === 'vote' && (
            <>
              <p>
                {state.voteStage === 2 ? 'Second tour (ex æquo). ' : ''}
                Votes confirmés : {state.ballots.cast}/{state.ballots.total}
              </p>
              <button className="btn btn-primary big" onClick={() => run('closeVote')}>
                Clôturer le vote maintenant
              </button>
            </>
          )}

          {state.phase === 'ended' && (
            <>
              <EndPanel state={state} />
              <button className="btn btn-primary big" onClick={() => run('newGame')}>
                Nouvelle partie
              </button>
              <p className="muted">Même salon, mêmes liens et mêmes joueurs : retour à la préparation avec de nouveaux rôles au lancement.</p>
            </>
          )}

          {err && <p className="error">{err}</p>}
        </section>
      </div>
      )}

      {state.phase !== 'lobby' && <ClueHistory state={state} />}

      {state.phase !== 'lobby' && (
      <section className="panel">
        <h3>Joueurs</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Joueur</th><th>État</th><th>Rôle</th><th>Mot</th></tr>
            </thead>
            <tbody>
              {state.players.map((p) => (
                <tr key={p.id} className={p.alive ? '' : 'dead-row'}>
                  <td><Animal id={p.animal} size={28} className={p.alive ? '' : 'dim'} /> {p.name}</td>
                  <td>
                    <span className={`dot ${p.connected ? 'on' : ''}`} /> {p.connected ? 'connecté' : 'hors ligne'}
                    {!p.alive && ' · éliminé'}
                  </td>
                  <td>{host.roles[p.id] ? <span className={`rolechip ${host.roles[p.id]}`}>{roleLabel(host.roles[p.id])}</span> : '—'}</td>
                  <td>{host.words[p.id] ?? '—'}</td>
                </tr>
              ))}
              {state.players.length === 0 && <tr><td colSpan={4} className="muted">Personne pour l’instant…</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      )}
    </div>
  );
}
