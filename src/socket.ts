import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { ActionResult, ClientState } from '../shared/types';

export const socket = io({ autoConnect: false });

const key = (kind: 'player' | 'admin', code: string) => `uw:${kind}:${code}`;
export function loadToken(kind: 'player' | 'admin', code: string): string | null {
  try {
    return localStorage.getItem(key(kind, code));
  } catch {
    return null;
  }
}
export function saveToken(kind: 'player' | 'admin', code: string, token: string) {
  try {
    localStorage.setItem(key(kind, code), token);
  } catch {
    /* stockage indisponible : la reprise après actualisation ne fonctionnera pas */
  }
}

export function removeToken(kind: 'player' | 'admin', code: string) {
  try {
    localStorage.removeItem(key(kind, code));
  } catch {
    /* ignoré */
  }
}

export function emitAck<T = ActionResult>(event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, res: T) => {
      if (err) resolve({ ok: false, error: 'Le serveur ne répond pas.' } as T);
      else resolve(res);
    });
  });
}

export type Status = 'connecting' | 'ready' | 'missing' | 'offline';

export function useRoom(code: string) {
  const [state, setState] = useState<ClientState | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const offset = useRef(0);

  const resume = useCallback(async () => {
    const adminToken = loadToken('admin', code) ?? undefined;
    const playerToken = loadToken('player', code) ?? undefined;
    const r = await emitAck<{ ok: boolean }>('session:resume', { code, adminToken, playerToken });
    setStatus(r.ok ? 'ready' : 'missing');
  }, [code]);

  useEffect(() => {
    const onState = (s: ClientState) => {
      offset.current = s.serverNow - Date.now();
      setState(s);
    };
    const onConnect = () => void resume();
    const onDisconnect = () => setStatus((st) => (st === 'missing' ? st : 'offline'));
    socket.on('state', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (!socket.connected) socket.connect();
    else void resume();
    return () => {
      socket.off('state', onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [resume]);

  const act = useCallback(
    (type: string, payload: Record<string, unknown> = {}) => emitAck<ActionResult>('act', { type, ...payload }),
    [],
  );

  const join = useCallback(
    async (name: string, animal: string): Promise<ActionResult> => {
      const r = await emitAck<{ ok: boolean; token?: string; error?: string }>('player:join', { name, animal });
      if (r.ok && r.token) {
        saveToken('player', code, r.token);
        return { ok: true };
      }
      return { ok: false, error: r.error ?? 'Erreur.' };
    },
    [code],
  );

  return { state, status, act, join, offset };
}

/** Horloge locale recalée sur l'horloge serveur. */
export function useServerNow(offset: React.MutableRefObject<number>, active: boolean): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const i = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(i);
  }, [active]);
  return Date.now() + offset.current;
}
