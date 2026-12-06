import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ActionResult, ClientState, PublicPlayer } from '../shared/types';
import { ANIMALS } from '../shared/animals';
import { Animal } from './animals';
import { Lobby } from './Lobby';
import { removeToken, emitAck } from './socket';
import { AnnouncementBanner, Camp, RosterGrid, ClueForm, GameLayout, ClueHistory, Countdown, DebriefOnlyNote, CurrentSpeaker, ORDER_PHASES, PHASE_LABEL, ShuffleDeck, roleLabel } from './ui';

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
  // Carte privée en fenêtre modale : jamais ouverte d'office, sauf pendant la découverte initiale (carte déjà visible).
  const [card, setCard] = useState<{ open: boolean; revealed: boolean }>({ open: false, revealed: false });
  const autoOpened = useRef(false);
  const [err, setErr] = useState('');
  const phase = state.phase;
  const round = state.round;
  // Sélection provisoire du vote collectif : locale, ce n'est PAS un vote enregistré.
  const [sel, setSel] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSel(undefined), [phase, round, state.voteStage]);
  // Découverte : la carte s'affiche d'elle-même (10 s), puis se range au début des indices ; elle reste consultable via « Ma carte ».
  useEffect(() => {
    if (phase === 'discovery') {
      autoOpened.current = true;
      setCard({ open: true, revealed: true });
    } else if (autoOpened.current) {
      autoOpened.current = false;
      setCard((c) => ({ ...c, open: false }));
    }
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

  const voteControls =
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
      </div>
    ) : null;

  const profile = (
    <section className="panel profile" aria-label="Profil et salon">
      <div className="profile-top">
        <div className="profile-id">
          <Animal id={mePub.animal} size={38} eliminated={!me.alive} connected={mePub.connected} />
          <div>
            <strong>{mePub.name}</strong>
            <small>{me.alive ? 'Au camp' : 'Spectateur·rice'}</small>
          </div>
        </div>
        <SecretCard
          state={state}
          open={card.open}
          startRevealed={card.revealed}
          onOpen={() => setCard({ open: true, revealed: false })}
          onClose={() => setCard((c) => ({ ...c, open: false }))}
        />
      </div>
      <div className="profile-meta">
        <span>Salon <b className="room">{state.code}</b></span>
        {state.round > 0 && state.phase !== 'ended' && <span>Manche {state.round}</span>}
        <span className="host-on"><span className={`dot ${state.hostConnected ? 'on' : ''}`} aria-hidden /> Orga {state.hostConnected ? 'connecté' : 'absent'}</span>
      </div>
    </section>
  );

  const main = (
    <section className="panel phase">
      <div className="act-head">
        <h2>
          {PHASE_LABEL[state.phase]}
          {state.round > 0 && state.phase !== 'ended' && state.phase !== 'shuffle' ? <span className="act-round"> · Manche {state.round}</span> : null}
        </h2>
        {(state.phase === 'discovery' || state.phase === 'clues' || state.phase === 'victim' || state.phase === 'debrief' || state.phase === 'vote') && (
          <Countdown deadline={state.deadline} now={now} total={state.phase === 'vote' ? 15000 : state.phase === 'discovery' ? 10000 : state.phase === 'victim' ? 30000 : state.phase === 'clues' ? state.turnMs : undefined} />
        )}
      </div>

      {(state.phase === 'debrief' || state.phase === 'vote' || state.phase === 'words' || state.phase === 'clues') && (
        <AnnouncementBanner a={state.announcement} players={state.players} />
      )}

      {(state.phase === 'debrief' || state.phase === 'vote') && <DebriefOnlyNote state={state} />}

      {state.phase === 'words' && (
        <p className="wait">L’organisateur prépare les mots du round {state.round}. Les rôles de la partie ne changent pas.</p>
      )}
      {state.phase === 'shuffle' && <ShuffleDeck />}
      {state.phase === 'discovery' && <p className="callout">Découvre ta carte. Les indices commencent bientôt.</p>}

      {state.phase === 'clues' && (
        <>
          <CurrentSpeaker state={state} meId={me.id} />
          {myTurn && me.alive && <ClueForm key={`${state.round}-${state.currentIdx}`} state={state} act={act} />}
        </>
      )}

      {state.phase === 'victim' &&
        (isImpostor && me.alive && vs ? (
          <>
            <p><strong>Choisissez tous le même civil</strong> (camp ou onglet « Joueurs »).</p>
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

      {state.phase === 'vote' &&
        (me.alive ? (
          <>
            <p>
              {state.voteStage === 2 ? 'Second tour entre ex æquo : touche' : 'Touche'} un survivant pour le sélectionner,
              puis confirme. Ton choix reste privé jusqu’au dépouillement.
              <span className="muted"> {state.ballots.cast}/{state.ballots.total} votes confirmés.</span>
            </p>
            {voteControls}
          </>
        ) : (
          <p className="wait">Tu observes le vote des survivants.</p>
        ))}

      {state.phase === 'ended' && (
        <>
          <EndPanel state={state} />
          <p className="wait">L’organisateur peut lancer une nouvelle partie dans ce salon.</p>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </section>
  );

  const seatProps = {
    players: state.players,
    activeId,
    meId: me.id,
    pickable,
    onPick,
    selectedId,
    highlightIds: vs?.unanimous ? [vs.unanimous] : undefined,
    votedIds: state.votedIds,
    order: ORDER_PHASES.includes(state.phase) ? state.order : undefined,
    tag: (p: PublicPlayer) => {
      if (vs && p.alive && pickable?.includes(p.id)) return <b className="count">{vs.tally[p.id] ?? 0}/{vs.total}</b>;
      if (p.revealedRole) return <span className={`rolechip ${p.revealedRole}`}>{roleLabel(p.revealedRole)}</span>;
      if (me.teammates.includes(p.id)) return <b className="mate">coéquipier</b>;
      if (p.id === me.id) return 'toi';
      return null;
    },
  };

  return (
    <GameLayout
      profile={profile}
      main={main}
      camp={<section className="camp-wrap"><Camp {...seatProps} /></section>}
      roster={<RosterGrid {...seatProps} />}
      history={<ClueHistory state={state} />}
      autoTab={pickable && onPick ? `${phase}-${round}-${state.voteStage}` : null}
    />
  );
}

/** Bouton « Ma carte » + fenêtre modale. La carte n'est accessible qu'une fois le rôle communiqué par le serveur. */
function SecretCard({ state, open, startRevealed, onOpen, onClose }: { state: ClientState; open: boolean; startRevealed: boolean; onOpen: () => void; onClose: () => void }) {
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

function CardModal({ state, startRevealed, onClose, returnFocus }: { state: ClientState; startRevealed: boolean; onClose: () => void; returnFocus: RefObject<HTMLButtonElement | null> }) {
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
    <div className="card-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="card-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="card-title">
        <div className="card-top">
          <h2 id="card-title">Ta carte secrète</h2>
          <button ref={closeBtn} type="button" className="card-close" aria-label="Fermer la carte" onClick={onClose}>×</button>
        </div>
        <div className={`card3d ${revealed ? 'revealed' : ''}`} onClick={() => setRevealed((r) => !r)}>
          <div className="card-inner">
            <div className="card-face face-front" aria-hidden={revealed}>
              <span className="card-fallback" aria-hidden>UNDERCOVER WEN</span>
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
            <Animal id={p.animal} size={32} eliminated={!p.alive} connected={p.connected} /> <span className="reveal-name">{p.name}</span> {roles[p.id] ? <span className={`rolechip ${roles[p.id]}`}>{roleLabel(roles[p.id])}</span> : '?'}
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
