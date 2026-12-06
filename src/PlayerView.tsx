import { useEffect, useState } from 'react';
import type { ActionResult, ClientState } from '../shared/types';
import { ANIMALS } from '../shared/animals';
import { Animal } from './animals';
import { Lobby } from './Lobby';
import { removeToken, emitAck } from './socket';
import { AnnouncementBanner, Camp, ClueForm, GameLayout, ClueHistory, Countdown, DebriefOnlyNote, CurrentSpeaker, ORDER_PHASES, PHASE_LABEL, ShuffleDeck, roleLabel } from './ui';

interface Props {
  state: ClientState;
  now: number;
  act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult>;
  join: (name: string, animal: string) => Promise<ActionResult>;
}

export function PlayerView({ state, now, act, join }: Props) {
  if (state.viewer === 'visitor') return <JoinForm state={state} join={join} />;
  return <Playing state={state} now={now} act={act} />;
}

function JoinForm({ state, join }: { state: ClientState; join: Props['join'] }) {
  const [name, setName] = useState('');
  const [animal, setAnimal] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (state.phase !== 'lobby') {
    return (
      <div className="panel center">
        <h2>Partie déjà commencée</h2>
        <p>Cette partie a déjà commencé : plus personne ne peut la rejoindre. Si tu y participais, rouvre le lien depuis le même navigateur.</p>
        <a className="btn" href="/">Retour à l’accueil</a>
      </div>
    );
  }
  if (state.players.length >= state.maxPlayers) {
    return (
      <div className="panel center">
        <h2>Salon complet</h2>
        <p>Les {state.maxPlayers} places de ce salon sont prises.</p>
        <a className="btn" href="/">Retour à l’accueil</a>
      </div>
    );
  }

  const submit = async () => {
    setBusy(true);
    const r = await join(name, animal);
    setBusy(false);
    if (!r.ok) setError(r.error);
  };

  return (
    <div className="panel">
      <h2>Rejoindre le salon {state.code}</h2>
      <label className="field">
        <span>Ton pseudo</span>
        <input
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex. Wen"
          autoComplete="off"
        />
      </label>
      <p className="muted">Choisis ton animal ({state.players.length} / {state.maxPlayers} joueurs au camp) :</p>
      <div className="animal-grid">
        {ANIMALS.map((a) => {
          const taken = state.takenAnimals.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              disabled={taken}
              className={`animal-opt ${animal === a.id ? 'selected' : ''}`}
              onClick={() => setAnimal(a.id)}
              aria-pressed={animal === a.id}
            >
              <Animal id={a.id} size={56} className={taken ? 'dim' : ''} />
              <span>{taken ? 'Pris' : a.name}</span>
            </button>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary big" disabled={!name.trim() || !animal || busy} onClick={submit}>
        Rejoindre
      </button>
    </div>
  );
}

function Playing({ state, now, act }: Pick<Props, 'state' | 'now' | 'act'>) {
  const me = state.me;
  const [cardOpen, setCardOpen] = useState(true);
  const [err, setErr] = useState('');
  const phase = state.phase;
  const round = state.round;
  // La carte s'ouvre toute seule à la découverte, puis se range au début des indices (reste consultable).
  // Sélection provisoire du vote collectif : locale, ce n'est PAS un vote enregistré.
  const [sel, setSel] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSel(undefined), [phase, round, state.voteStage]);
  useEffect(() => {
    if (phase === 'discovery') setCardOpen(true);
    else if (phase === 'clues') setCardOpen(false);
  }, [phase, round]);
  if (!me) return null;
  const leave = async () => {
    await emitAck('player:leave', {});
    removeToken('player', state.code);
  };
  const mePub = state.players.find((p) => p.id === me.id)!;
  const byId = (id: string) => state.players.find((p) => p.id === id);
  const activeId = state.phase === 'clues' ? state.order[state.currentIdx] : null;
  const isImpostor = me.role === 'impostor';

  const run = async (type: string, payload: Record<string, unknown>) => {
    const r = await act(type, payload);
    setErr(r.ok ? '' : r.error);
  };

  // Sélection pour le camp (vue contextuelle)
  let pickable: string[] | undefined;
  let onPick: ((id: string) => void) | undefined;
  let selectedId: string | null | undefined;
  const vs = me.victim;
  if (state.phase === 'victim' && isImpostor && me.alive) {
    pickable = state.players.filter((p) => p.alive && state.me && p.id !== me.id && !me.teammates.includes(p.id)).map((p) => p.id);
    onPick = (id) => run('pickVictim', { targetId: me.myPick === id ? null : id });
    selectedId = me.myPick;
  } else if (state.phase === 'vote' && me.alive) {
    const base = state.candidates ?? state.players.filter((p) => p.alive).map((p) => p.id);
    if (me.myVote === undefined) {
      pickable = base.filter((id) => id !== me.id);
      onPick = (id) => setSel((cur) => (cur === id ? undefined : id));
      selectedId = sel && sel !== 'blank' ? sel : null;
    } else {
      selectedId = me.myVote; // vote confirmé et verrouillé (visible de toi seul)
    }
  }

  const myTurn = activeId === me.id;

  if (state.phase === 'lobby') {
    return (
      <div className="player-layout">
        <header className="me-bar">
          <Animal id={mePub.animal} size={52} />
          <div>
            <strong>{mePub.name}</strong>
            <small>Salon {state.code}</small>
          </div>
          <span className={`dot ${state.hostConnected ? 'on' : ''}`} title="Organisateur connecté" />
        </header>
        <Lobby state={state} isHost={false} act={act} onLeave={leave} />
      </div>
    );
  }

  const voteDock =
    state.phase === 'vote' && me.alive ? (
        <div className="vote-dock" role="region" aria-label="Mon vote">
          {me.myVote !== undefined ? (
            <p className="vote-locked" role="status">
              {me.myVote ? `Vote confirmé : ${byId(me.myVote)?.name} 🔒` : 'Vote blanc confirmé 🔒'}
            </p>
          ) : (
            <>
              <p className="vote-choice">
                Ton choix : <strong>{sel === 'blank' ? 'Vote blanc' : sel ? byId(sel)?.name : '—'}</strong>
              </p>
              <div className="btn-row">
                <button
                  className={`btn ${sel === 'blank' ? 'btn-primary' : ''}`}
                  aria-pressed={sel === 'blank'}
                  onClick={() => setSel((cur) => (cur === 'blank' ? undefined : 'blank'))}
                >
                  Vote blanc
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!sel || busy}
                  onClick={async () => {
                    setBusy(true);
                    await run('vote', { targetId: sel === 'blank' ? null : sel });
                    setBusy(false);
                  }}
                >
                  Confirmer mon vote
                </button>
              </div>
            </>
          )}
          {err && <p className="error">{err}</p>}
        </div>
    ) : null;

  return (
    <GameLayout
      main={
        <>
      <header className="me-bar">
        <Animal id={mePub.animal} size={52} eliminated={!me.alive} />
        <div>
          <strong>{mePub.name}</strong>
          <small>{me.alive ? 'Au camp' : 'Spectateur·rice'}</small>
        </div>
        <span className={`dot ${state.hostConnected ? 'on' : ''}`} title="Organisateur connecté" />
      </header>

      <SecretCard open={cardOpen} setOpen={setCardOpen} state={state} discovering={state.phase === 'discovery'} />

      <section className="panel phase">
        <div className="phase-head">
          <h2>{PHASE_LABEL[state.phase]}{state.round > 0 && state.phase !== 'ended' ? ` · Round ${state.round}` : ''}</h2>
          {(state.phase === 'discovery' || state.phase === 'clues' || state.phase === 'victim' || state.phase === 'debrief' || state.phase === 'vote') && (
            <Countdown deadline={state.deadline} now={now} total={state.phase === 'vote' ? 15000 : state.phase === 'discovery' ? 10000 : state.phase === 'victim' ? 30000 : state.phase === 'clues' ? state.turnMs : undefined} />
          )}
        </div>

        {(state.phase === 'debrief' || state.phase === 'vote' || state.phase === 'words' || state.phase === 'clues') && (
          <AnnouncementBanner a={state.announcement} players={state.players} />
        )}

        {(state.phase === 'debrief' || state.phase === 'vote') && <DebriefOnlyNote state={state} />}

        {state.phase === 'words' && (
          <p>
            L’organisateur prépare les mots du round {state.round}. Les rôles de la partie ne changent pas.
          </p>
        )}
        {state.phase === 'shuffle' && <ShuffleDeck />}
        {state.phase === 'discovery' && (
          <p className="callout">Découvre ta carte. Les indices commencent bientôt.</p>
        )}

        {state.phase === 'clues' && (
          <>
            <CurrentSpeaker state={state} meId={me.id} />
            {myTurn && me.alive && <ClueForm key={`${state.round}-${state.currentIdx}`} state={state} act={act} />}
          </>
        )}

        {state.phase === 'victim' &&
          (isImpostor && me.alive && vs ? (
            <>
              <h3>Choisissez votre cible</h3>
              <p>Choisissez tous le même civil.</p>
              <ul className="teampicks">
                {Object.entries(me.teamPicks).map(([id, target]) => (
                  <li key={id}>
                    {byId(id)?.name}
                    {id === me.id ? ' (toi)' : ''} → <strong>{target ? byId(target)?.name : '—'}</strong>
                  </li>
                ))}
              </ul>
              <p className={vs.unanimous ? 'callout' : 'muted'} role="status">
                {vs.unanimous
                  ? `Vous avez tous choisi ${byId(vs.unanimous)?.name} · ${vs.total}/${vs.total}`
                  : 'Vous devez choisir la même cible.'}
              </p>
              <button className="btn btn-primary big" disabled={!vs.unanimous} onClick={() => run('confirmVictim', {})}>
                {vs.unanimous ? `Confirmer l’élimination de ${byId(vs.unanimous)?.name}` : 'En attente d’un accord'}
              </button>
              <small>Sans accord à la fin du chrono, un civil sera éliminé au hasard.</small>
            </>
          ) : (
            <p className="wait">Le camp s’endort… Patiente pendant que la nuit passe.</p>
          ))}

        {state.phase === 'debrief' && <p>Discutez sur Discord : qui est suspect ? Le vote arrive.</p>}

        {state.phase === 'vote' && (
          <>
            {me.alive ? (
              <>
                <p>
                  {state.voteStage === 2 ? 'Second tour entre ex æquo : touche' : 'Touche'} un survivant pour le sélectionner,
                  puis confirme. Ton choix reste privé jusqu’au dépouillement.
                </p>
                <p className="muted">{state.ballots.cast}/{state.ballots.total} votes confirmés</p>
              </>
            ) : (
              <p className="wait">Tu observes le vote des survivants.</p>
            )}
          </>
        )}

        {state.phase === 'ended' && (
          <>
            <EndPanel state={state} />
            <p className="wait">L’organisateur peut lancer une nouvelle partie dans ce salon.</p>
          </>
        )}
        {err && <p className="error">{err}</p>}
      </section>
        </>
      }
      camp={
      <section className="camp-wrap">
        <Camp
          players={state.players}
          activeId={activeId}
          meId={me.id}
          pickable={pickable}
          onPick={onPick}
          selectedId={selectedId}
          highlightIds={vs?.unanimous ? [vs.unanimous] : undefined}
          votedIds={state.votedIds}
          order={ORDER_PHASES.includes(state.phase) ? state.order : undefined}
          tag={(p) => {
            if (vs && p.alive && pickable?.includes(p.id)) return <b className="count">{vs.tally[p.id] ?? 0}/{vs.total}</b>;
            if (p.revealedRole) return <span className={`rolechip ${p.revealedRole}`}>{roleLabel(p.revealedRole)}</span>;
            if (me.teammates.includes(p.id)) return <b className="mate">coéquipier</b>;
            if (p.id === me.id) return 'toi';
            return null;
          }}
        />
      </section>
      }
      dock={voteDock}
      history={<ClueHistory state={state} />}
    />
  );
}

function SecretCard({ open, setOpen, state, discovering }: { open: boolean; setOpen: (b: boolean) => void; state: ClientState; discovering: boolean }) {
  const me = state.me!;
  if (!me.role) return null;
  const mates = me.teammates.map((id) => state.players.find((p) => p.id === id)).filter(Boolean);
  return (
    <section className={`secret ${open ? 'open' : ''} ${discovering ? 'envelope' : ''}`} key={discovering ? `d${state.round}` : 'k'}>
      <button className="secret-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Masquer ma carte' : 'Voir ma carte secrète'}
      </button>
      {open && (
        <div className={`secret-body ${me.role}`}>
          <div className={`secret-role ${me.role}`}>Tu es {me.role === 'civil' ? 'CIVIL' : 'IMPOSTEUR'}</div>
          <div className="secret-word">{me.word ?? <span className="muted">Mot du prochain round à venir…</span>}</div>
          {me.role === 'impostor' && (
            <div className="secret-mates">
              {mates.length === 0 ? (
                'Tu es le seul imposteur'
              ) : (
                <>
                  Coéquipiers :
                  <ul className="mates-list">
                    {mates.map((m) => (
                      <li key={m!.id} className={m!.alive ? '' : 'dead'}>
                        <Animal id={m!.animal} size={28} eliminated={!m!.alive} connected={m!.connected} /> {m!.name}{' '}
                        <small>{m!.alive ? '(en vie)' : '(éliminé·e)'}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function EndPanel({ state }: { state: ClientState }) {
  const roles = state.reveal?.roles ?? {};
  const aliveOf = (r: string) => state.players.filter((p) => p.alive && roles[p.id] === r).length;
  const imp = aliveOf('impostor');
  const civ = aliveOf('civil');
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
  return (
    <div className="end">
      {state.endReason === 'interrupted' ? (
        <>
          <p className="winner interrupted">Partie interrompue par l’organisateur</p>
          <p className="center" role="status">
            Aucun gagnant.
            <small>
              Survivants : {plural(imp, 'imposteur')} · {plural(civ, 'civil')}
            </small>
          </p>
        </>
      ) : (
        <>
          <p className={`winner ${state.winner}`}>
            {state.winner === 'civil' ? 'Les civils gagnent !' : 'Les imposteurs gagnent !'}
          </p>
          <p className="center" role="status">
            {state.winner === 'civil'
              ? 'Tous les imposteurs ont été éliminés.'
              : 'Les imposteurs sont au moins aussi nombreux que les civils.'}
            <small>
              Survivants : {plural(imp, 'imposteur')} · {plural(civ, 'civil')}
            </small>
          </p>
        </>
      )}
      <ul className="reveal">
        {state.players.map((p) => (
          <li key={p.id} className={roles[p.id]}>
            <Animal id={p.animal} size={32} eliminated={!p.alive} connected={p.connected} /> {p.name} — {roles[p.id] ? <span className={`rolechip ${roles[p.id]}`}>{roleLabel(roles[p.id])}</span> : '?'}
          </li>
        ))}
      </ul>
      {state.reveal?.history.length ? (
        <p className="muted">
          Mots : {state.reveal.history.map((h) => `${h.civil} / ${h.impostor}`).join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
