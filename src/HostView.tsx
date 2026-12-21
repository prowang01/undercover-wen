import { useEffect, useState } from 'react';
import type { ActionResult, ClientState, PublicPlayer } from '../shared/types';
import { Animal } from './animals';
import { AnnouncementBanner, GameLayout, Countdown, CopyButton, PHASE_LABEL, ShuffleDeck, roleLabel } from './ui';
import { Camp, RosterGrid } from './camp';
import { ClueHistory, DebriefOnlyNote, CurrentSpeaker, ORDER_PHASES } from './clues';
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
  // Choix locaux rattachés à une partie et à une manche précises : rien ne passe d'une partie à la suivante.
  const roundKey = `${state.gameIndex}-${state.round}`;
  const [stopFor, setStopFor] = useState<number | null>(null); // partie dont la fin est en attente de confirmation
  const confirmStop = stopFor === state.gameIndex;
  const setConfirmStop = (on: boolean) => setStopFor(on ? state.gameIndex : null);
  const [normalFor, setNormalFor] = useState(''); // manche (partie-manche) pour laquelle « Manche normale » a été choisie
  const [pending, setPending] = useState(false);
  // Choix des mots (local à la préparation, rien n'est lancé tant que « Lancer le round » n'est pas cliqué).
  const [wordsChoice, setWordsChoice] = useState<{ key: string; mode: 'change' } | null>(null);
  const choice = wordsChoice?.key === roundKey ? wordsChoice.mode : null;
  // Mots tapés mais non distribués : effacés à chaque nouvelle partie.
  // biome-ignore lint/correctness/useExhaustiveDependencies: remise à zéro voulue à chaque changement de partie
  useEffect(() => {
    setCivil('');
    setImpostor('');
  }, [state.gameIndex]);
  const reusable = host.reusableWords;
  const askWords = state.phase === 'words' && state.canDebriefOnly && normalFor === roundKey && !!reusable && !choice;
  const byId = (id: string) => state.players.find((p) => p.id === id);
  const activeId = state.phase === 'clues' ? state.order[state.currentIdx] : null;

  const run = async (type: string, payload: Record<string, unknown> = {}) => {
    const r = await act(type, payload);
    setErr(r.ok ? '' : r.error);
    return r.ok;
  };

  const cluesDone = state.phase === 'clues' && state.currentIdx >= state.order.length;
  const activeName = state.phase === 'clues' ? byId(state.order[state.currentIdx])?.name : undefined;

  const timedPhase =
    state.phase === 'shuffle' ||
    state.phase === 'discovery' ||
    state.phase === 'clues' ||
    state.phase === 'victim' ||
    state.phase === 'debrief' ||
    state.phase === 'vote';
  const total =
    state.phase === 'vote'
      ? 15000
      : state.phase === 'discovery'
        ? 10000
        : state.phase === 'shuffle'
          ? 2800
          : state.phase === 'victim'
            ? 30000
            : state.phase === 'clues'
              ? state.turnMs
              : 180000;

  const options = (
    <details className="panel options">
      <summary>Options organisateur</summary>
      <p>
        <strong>Lien admin privé</strong> : à garder pour toi. Il te rend les commandes si tu changes d’appareil ou de navigateur.
      </p>
      <CopyButton text={adminLink} label="Copier mon lien admin" />
      {state.phase !== 'lobby' && state.phase !== 'ended' && (
        <div className="restart">
          {!confirmStop ? (
            <button className="btn btn-ghost" onClick={() => setConfirmStop(true)}>
              Terminer la partie
            </button>
          ) : (
            <>
              <p className="error">Terminer cette partie ? Aucun gagnant ne sera désigné.</p>
              <div className="btn-row">
                <button className="btn btn-ghost" onClick={() => setConfirmStop(false)}>
                  Annuler
                </button>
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
  );
  const lobbyHead = (
    <>
      <header className="host-bar panel">
        <div className="grow">
          <h2>{PHASE_LABEL[state.phase]}</h2>
        </div>
      </header>
      {options}
    </>
  );
  const profile = (
    <section className="panel profile" aria-label="Organisateur et salon">
      <div className="profile-top">
        <div className="profile-id">
          <span className="host-mark" aria-hidden>
            ★
          </span>
          <div>
            <strong>Organisateur</strong>
            <small>Tu ne joues pas</small>
          </div>
        </div>
        <div className="profile-room">
          <small>Salon</small>
          <b className="room">{state.code}</b>
        </div>
      </div>
      {state.round > 0 && state.phase !== 'ended' && (
        <div className="profile-meta">
          <span>Manche {state.round}</span>
        </div>
      )}
      {options}
    </section>
  );
  const seatProps = {
    players: state.players,
    activeId,
    order: ORDER_PHASES.includes(state.phase) ? state.order : undefined,
    votedIds: state.votedIds,
    highlightIds: host.victim?.unanimous ? [host.victim.unanimous] : undefined,
    tag: (p: PublicPlayer) => (
      <span className={`rolechip ${host.roles[p.id] ?? ''}`}>
        {host.roles[p.id] ? roleLabel(host.roles[p.id]) : ''}
        {host.victim && p.alive && host.victim.tally[p.id] !== undefined && ` · ${host.victim.tally[p.id]}/${host.victim.total}`}
      </span>
    ),
  };
  const camp = (
    <section className="camp-wrap">
      <Camp {...seatProps} />
    </section>
  );
  const controls = (
    <section className="panel controls">
      <div className="act-head">
        <h2>
          {PHASE_LABEL[state.phase]}
          {state.round > 0 && state.phase !== 'ended' && state.phase !== 'shuffle' ? (
            <span className="act-round"> · Manche {state.round}</span>
          ) : null}
        </h2>
        {timedPhase && <Countdown deadline={state.deadline} now={now} total={total} />}
      </div>
      <AnnouncementBanner a={state.announcement} players={state.players} />

      {(state.phase === 'debrief' || state.phase === 'vote') && <DebriefOnlyNote state={state} />}

      {state.phase === 'words' && state.canDebriefOnly && normalFor !== roundKey && (
        <>
          <h3>Manche {state.round}</h3>
          <div className="btn-row">
            <button className="btn btn-primary big" onClick={() => setNormalFor(roundKey)}>
              Manche normale
            </button>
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
          <p>
            <strong>Mot des civils :</strong> {reusable.civil}
            <br />
            <strong>Mot des imposteurs :</strong> {reusable.impostor}
          </p>
          <div className="btn-row">
            <button
              className="btn btn-primary big"
              disabled={pending}
              onClick={async () => {
                setPending(true);
                await run('keepWords', { round: state.round });
                setPending(false);
              }}
            >
              Garder les mêmes mots et lancer
            </button>
            <button className="btn big" onClick={() => setWordsChoice({ key: roundKey, mode: 'change' })}>
              Changer les mots
            </button>
          </div>
        </>
      )}

      {state.phase === 'words' && !askWords && !(state.canDebriefOnly && normalFor !== roundKey) && (
        <>
          <h3>Round {state.round} : nouveaux mots</h3>
          <p className="muted">
            Rôles et éliminations conservés ; seule la paire de mots change. Rien n’est distribué avant « Lancer le round ».
          </p>
          <div className="words-grid">
            <label className="field">
              <span>Mot des civils</span>
              <input value={civil} onChange={(e) => setCivil(e.target.value)} maxLength={40} />
            </label>
            <label className="field">
              <span>Mot des imposteurs</span>
              <input value={impostor} onChange={(e) => setImpostor(e.target.value)} maxLength={40} />
            </label>
          </div>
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
            <button className="btn btn-ghost" onClick={() => setWordsChoice(null)}>
              Retour au choix des mots
            </button>
          )}
        </>
      )}

      {state.phase === 'shuffle' && <ShuffleDeck />}

      {state.phase === 'discovery' && (
        <p className="callout">
          Les joueurs découvrent leur carte ({host.currentWords?.civil} / {host.currentWords?.impostor}). Les indices commencent
          automatiquement à la fin du compte à rebours.
        </p>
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
          <p className="muted">
            Choix secret des imposteurs : même cible, sinon un civil est éliminé au hasard à l’échéance. Rien à décider.
          </p>
          <ul className="teampicks">
            {Object.entries(host.victimPicks).map(([id, t]) => (
              <li key={id}>
                {byId(id)?.name} → <strong>{t ? byId(t)?.name : 'pas de choix'}</strong>
              </li>
            ))}
          </ul>
          {host.victim?.unanimous ? (
            <p className="callout">
              Ils ont tous choisi {byId(host.victim.unanimous)?.name} · {host.victim.total}/{host.victim.total}
            </p>
          ) : (
            <p className="muted">Pas encore d’accord sur la cible.</p>
          )}
        </>
      )}

      {state.phase === 'debrief' && (
        <div className="btn-row">
          <button className="btn" onClick={() => run('extendDebrief')}>
            +1 min
          </button>
          <button className="btn btn-primary" onClick={() => run('skipDebrief')}>
            Passer au vote
          </button>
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
  );
  const playersPanel = (
    <details className="panel players-panel">
      <summary>
        Joueurs ({state.players.filter((p) => p.alive).length} en jeu / {state.players.length})
      </summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Joueur</th>
              <th>Partie</th>
              <th>Connexion</th>
              <th>Rôle</th>
              <th>Mot</th>
            </tr>
          </thead>
          <tbody>
            {state.players.map((p) => (
              <tr key={p.id} className={p.alive ? '' : 'dead-row'}>
                <td>
                  <Animal id={p.animal} size={32} eliminated={!p.alive} connected={p.connected} /> {p.name}
                </td>
                <td>{p.alive ? 'En jeu' : <strong>Éliminé</strong>}</td>
                <td>
                  {p.connected ? (
                    <span className="conn on">
                      <span className="dot on" /> Connecté
                    </span>
                  ) : (
                    <span className="conn off">Déconnecté</span>
                  )}
                </td>
                <td>{host.roles[p.id] ? <span className={`rolechip ${host.roles[p.id]}`}>{roleLabel(host.roles[p.id])}</span> : '—'}</td>
                <td>{host.words[p.id] ?? '—'}</td>
              </tr>
            ))}
            {state.players.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  Personne pour l’instant…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </details>
  );

  if (state.phase === 'lobby')
    return (
      <div className="host-layout">
        {lobbyHead}
        <Lobby state={state} isHost act={act} />
      </div>
    );

  return (
    <GameLayout
      profile={profile}
      main={controls}
      camp={camp}
      roster={<RosterGrid {...seatProps} />}
      history={<ClueHistory state={state} />}
      side={playersPanel}
    />
  );
}
