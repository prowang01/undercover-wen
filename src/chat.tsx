import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH, type ActionResult, type ChatMessage, type ClientState } from '../shared/types';
import { Animal } from './animals';

/** Cadenas (bouton et en-tête du chat). */
function Lock() {
  return (
    <svg className="chat-lock" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Bouton « Chat privé » (à côté de « Ma carte ») ; pastille = messages des coéquipiers non lus. */
export function ChatButton({ open, unread, onToggle }: { open: boolean; unread: number; onToggle: () => void }) {
  return (
    <button type="button" className={`btn chat-btn ${open ? 'on' : ''}`} aria-expanded={open} aria-controls="chat-panel" onClick={onToggle}>
      <Lock />
      Chat privé
      {unread > 0 && !open && (
        <>
          <span className="chat-unread" aria-hidden>
            {unread}
          </span>
          <span className="sr-only">{`, ${unread} nouveau${unread > 1 ? 'x' : ''} message${unread > 1 ? 's' : ''}`}</span>
        </>
      )}
    </button>
  );
}

/** Messages non lus : ceux des coéquipiers arrivés après le dernier message vu panneau ouvert. */
export function useChatUnread(chat: ChatMessage[] | undefined, meId: string, open: boolean) {
  const [seen, setSeen] = useState(0);
  const last = chat?.at(-1)?.id ?? 0;
  useEffect(() => {
    if (open) setSeen(last);
  }, [open, last]);
  return chat ? chat.filter((m) => m.id > seen && m.playerId !== meId).length : 0;
}

/**
 * Chat privé des imposteurs. PC : panneau de la colonne droite (le carnet reste dessous).
 * Téléphone : tiroir posé au-dessus de la barre d'action (chrono et boutons restent visibles), avec une croix.
 * Les messages sont rendus en texte brut ; le serveur décide seul qui reçoit l’historique.
 */
export function ChatPanel({
  state,
  act,
  onClose,
}: {
  state: ClientState;
  act: (type: string, payload?: Record<string, unknown>) => Promise<ActionResult>;
  onClose: () => void;
}) {
  const me = state.me!;
  const chat = me.chat ?? [];
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const len = [...text].length;
  const lastId = chat.at(-1)?.id ?? 0;

  // Toujours sur le dernier message (ouverture, nouvel envoi, reconnexion).
  // biome-ignore lint/correctness/useExhaustiveDependencies: on suit l’arrivée d’un nouveau message
  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async () => {
    const t = text.trim();
    if (busy) return;
    if (!t) return setError('Écris un message avant de l’envoyer.');
    if ([...t].length > MAX_CHAT_LENGTH) return setError(`Message trop long (${MAX_CHAT_LENGTH} caractères maximum).`);
    setBusy(true);
    const r = await act('chat', { text: t });
    setBusy(false);
    if (r.ok) {
      setText('');
      setError('');
    } else setError(r.error);
  };

  const byId = (id: string) => state.players.find((p) => p.id === id);
  return (
    <section className="panel chat" id="chat-panel" aria-label="Chat privé des imposteurs">
      <header className="chat-head">
        <span className="chat-head-icon" aria-hidden>
          <Lock />
        </span>
        <div className="chat-head-text">
          <h3>Chat imposteurs</h3>
          <small>Réservé aux imposteurs en jeu</small>
        </div>
        <button type="button" className="chat-close" aria-label="Fermer le chat" onClick={onClose}>
          ×
        </button>
      </header>
      <ol className="chat-list" ref={list} aria-live="polite">
        {chat.length === 0 && <li className="chat-empty muted">Aucun message. Seuls tes coéquipiers vivants voient ce chat.</li>}
        {chat.map((m) => {
          const mine = m.playerId === me.id;
          return (
            <li key={m.id} className={`chat-msg ${mine ? 'mine' : ''}`}>
              {!mine && <Animal id={byId(m.playerId)?.animal ?? ''} size={30} />}
              <div className="chat-bubble-wrap">
                <span className="chat-name">{mine ? 'Toi' : m.name}</span>
                <p className="chat-bubble">{m.text}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          ref={input}
          aria-label="Message au chat des imposteurs"
          placeholder="Écrire un message…"
          value={text}
          maxLength={MAX_CHAT_LENGTH}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          Envoyer
        </button>
      </form>
      <small className={`chat-count ${error ? 'error' : 'muted'}`} role={error ? 'alert' : undefined}>
        {error || `${len} / ${MAX_CHAT_LENGTH}`}
      </small>
    </section>
  );
}
