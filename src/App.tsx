import { type ReactNode, useEffect, useState } from 'react';
import { emitAck, loadToken, saveToken, socket, useRoom, useServerNow } from './socket';
import { HostView } from './HostView';
import { PlayerView } from './PlayerView';
import { Brand, SiteHeader } from './brand';
import { MAX_PLAYERS } from '../shared/types';

const ROOM_RE = /^\/r\/([A-Za-z]{5})\/?$/;

function navigate(path: string) {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export default function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => {
      setPath(location.pathname);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', f);
    return () => window.removeEventListener('popstate', f);
  }, []);
  const m = ROOM_RE.exec(path);
  const clean = path.replace(/\/+$/, '');
  let page: ReactNode;
  let isHome = false;
  if (m) page = <Room code={m[1].toUpperCase()} />;
  else if (clean === '/create') page = <CreatePage />;
  else if (clean === '/join') page = <JoinPage />;
  else {
    page = <Home />;
    isHome = true;
  }
  return (
    <div className="app">
      <div className="stars" aria-hidden />
      {!isHome && <SiteHeader />}
      <main className="shell">{page}</main>
    </div>
  );
}

function Home() {
  return (
    <div className="home">
      <Brand hero />
      <p className="tagline">
        Un mot secret, des imposteurs et des amis à démasquer.
        <br />
        Une adaptation communautaire inspirée du format de Mastu.
        <br />
        Retrouvez-vous sur Discord pour jouer.
      </p>
      <div className="home-actions">
        <button className="btn btn-primary big" onClick={() => navigate('/create')}>
          Créer une partie
        </button>
        <button className="btn big" onClick={() => navigate('/join')}>
          Rejoindre une partie
        </button>
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  hint?: string;
}) {
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="stepper">
        <button type="button" className="btn" aria-label={`${label} : moins`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <strong>{value}</strong>
        <button type="button" className="btn" aria-label={`${label} : plus`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function CreatePage() {
  const [maxPlayers, setMax] = useState(12);
  const [impostors, setImp] = useState(3);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const maxImp = Math.max(1, Math.ceil(maxPlayers / 2) - 1);

  const changeMax = (n: number) => {
    setMax(n);
    setImp((i) => Math.min(i, Math.max(1, Math.ceil(n / 2) - 1)));
  };
  const create = async () => {
    setBusy(true);
    setErr('');
    if (!socket.connected) socket.connect();
    const r = await emitAck<{ ok: boolean; code?: string; adminToken?: string; error?: string }>('room:create', { maxPlayers, impostors });
    setBusy(false);
    if (!r.ok || !r.code || !r.adminToken) return setErr(r.error ?? 'Impossible de créer le salon.');
    saveToken('admin', r.code, r.adminToken);
    navigate(`/r/${r.code}`);
  };
  return (
    <div className="form-page">
      <button className="btn btn-ghost back" onClick={() => navigate('/')}>
        ← Accueil
      </button>
      <section className="panel">
        <h2>Créer une partie</h2>
        <p className="muted">Tu organises sans jouer : tu n’es pas compté dans les joueurs. Tout reste modifiable dans le salon.</p>
        <Stepper label="Nombre maximal de joueurs" value={maxPlayers} min={3} max={MAX_PLAYERS} onChange={changeMax} />
        <Stepper
          label="Nombre d’imposteurs"
          value={impostors}
          min={1}
          max={maxImp}
          onChange={setImp}
          hint={`Maximum ${maxImp} pour ${maxPlayers} joueurs : il faut plus de civils que d’imposteurs.`}
        />
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <button className="btn btn-primary big" disabled={busy} onClick={create}>
          Créer le salon
        </button>
      </section>
    </div>
  );
}

function JoinPage() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.replace(/\s+/g, '').toUpperCase();
    if (!c) return setErr('Saisis le code du salon.');
    setBusy(true);
    setErr('');
    if (!socket.connected) socket.connect();
    const r = await emitAck<{ ok: boolean; code?: string; status?: 'open' | 'full' | 'started'; error?: string }>('room:check', {
      code: c,
    });
    setBusy(false);
    if (!r.ok || !r.code) return setErr(r.error ?? 'Salon introuvable. Vérifie le code.');
    // Un joueur ou l'organisateur déjà inscrit peut toujours revenir.
    const known = loadToken('player', r.code) || loadToken('admin', r.code);
    if (!known && r.status === 'full') return setErr('Ce salon est complet.');
    if (!known && r.status === 'started') return setErr('La partie a déjà commencé : on ne peut plus la rejoindre.');
    navigate(`/r/${r.code}`);
  };
  return (
    <div className="form-page">
      <button className="btn btn-ghost back" onClick={() => navigate('/')}>
        ← Accueil
      </button>
      <form className="panel" onSubmit={submit}>
        <h2>Rejoindre une partie</h2>
        <label className="field">
          <span>Code du salon</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCDE"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            className="code-input"
            autoFocus
          />
        </label>
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <button className="btn btn-primary big" type="submit" disabled={busy}>
          Continuer
        </button>
      </form>
    </div>
  );
}

function Room({ code }: { code: string }) {
  // Lien admin : /r/CODE#admin=TOKEN → stocké localement puis retiré de l'URL.
  useState(() => {
    const m = /admin=([\w-]+)/.exec(location.hash);
    if (m) {
      saveToken('admin', code, m[1]);
      history.replaceState(null, '', location.pathname);
    }
  });

  const { state, status, act, join, offset } = useRoom(code);
  const timed = !!state && state.deadline !== null;
  const now = useServerNow(offset, timed);
  const adminToken = loadToken('admin', code);
  const adminLink = `${location.origin}/r/${code}#admin=${adminToken ?? ''}`;

  if (status === 'missing')
    return (
      <div className="panel center">
        <h2>Salon introuvable</h2>
        <p>Le code {code} n’existe pas ou a expiré. Vérifie-le auprès de l’organisateur.</p>
        <button className="btn" onClick={() => navigate('/')}>
          Accueil
        </button>
      </div>
    );
  if (!state) return <div className="panel center">Connexion au campement…</div>;

  return (
    <>
      {status === 'offline' && <div className="offline-bar">Connexion perdue — reconnexion… ta place est conservée.</div>}
      {state.viewer === 'host' ? (
        <HostView state={state} now={now} act={act} adminLink={adminLink} />
      ) : (
        <PlayerView state={state} now={now} act={act} join={join} />
      )}
    </>
  );
}
