import { describe, it, expect } from 'vitest';
import { Game, SHUFFLE_MS } from '../server/game';
import { viewFor } from '../server/views';
import { ANIMAL_IDS } from '../shared/animals';
import { CHAT_HISTORY, MAX_CHAT_LENGTH } from '../shared/types';

/** Partie lancée, rôles imposés : `imps` premiers joueurs imposteurs, mots distribués (phase de mélange). */
function setup(n = 6, imps = 2) {
  let t = 1_000_000;
  const g = new Game('CHAT', () => t);
  for (let i = 0; i < n; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
  g.setImpostors(imps);
  g.start();
  g.players.forEach((p, i) => (p.role = i < imps ? 'impostor' : 'civil'));
  g.setWords('Sapin', 'Bambou');
  const reveal = () => {
    t += SHUFFLE_MS + 1;
    g.tick();
  };
  return { g, reveal, p: g.players };
}
const view = (g: Game, id: string) => viewFor(g, { kind: 'player', id }, 0);

describe('chat privé des imposteurs : accès', () => {
  it('fermé pendant le mélange, ouvert à la révélation pour les imposteurs vivants seulement', () => {
    const { g, reveal, p } = setup();
    expect(g.phase).toBe('shuffle');
    expect(g.canChat(p[0].id)).toBe(false);
    expect(g.sendChat(p[0].id, 'trop tôt')).toEqual({ ok: false, error: 'Chat réservé aux imposteurs en jeu.' });
    expect(view(g, p[0].id).me!.chat).toBeUndefined();
    reveal();
    expect(g.canChat(p[0].id)).toBe(true);
    expect(g.canChat(p[1].id)).toBe(true);
    expect(g.canChat(p[2].id)).toBe(false); // civil
    expect(g.canChat('inconnu')).toBe(false);
    expect(view(g, p[0].id).me!.chat).toEqual([]);
  });

  it('historique transmis aux seuls imposteurs autorisés, jamais aux civils, visiteurs ni à l’organisateur', () => {
    const { g, reveal, p } = setup();
    reveal();
    expect(g.sendChat(p[0].id, 'On vise P3 ?').ok).toBe(true);
    expect(view(g, p[1].id).me!.chat!.map((m) => [m.name, m.text])).toEqual([['P0', 'On vise P3 ?']]);
    for (const who of [{ kind: 'player' as const, id: p[2].id }, { kind: 'visitor' as const }, { kind: 'host' as const }]) {
      const json = JSON.stringify(viewFor(g, who, 0));
      expect(json).not.toContain('On vise P3');
      expect(json).not.toContain('"chat"');
    }
    expect(g.sendChat(p[2].id, 'je suis civil')).toEqual({ ok: false, error: 'Chat réservé aux imposteurs en jeu.' });
    expect(g.chat).toHaveLength(1);
  });

  it('retiré à l’élimination : l’éliminé perd l’accès, et le dernier imposteur seul aussi', () => {
    const { g, reveal, p } = setup(7, 3);
    reveal();
    g.sendChat(p[0].id, 'premier');
    p[0].alive = false; // éliminé (2 imposteurs vivants restants)
    expect(g.canChat(p[0].id)).toBe(false);
    expect(view(g, p[0].id).me!.chat).toBeUndefined();
    expect(g.canChat(p[1].id)).toBe(true);
    expect(view(g, p[1].id).me!.chat!.map((m) => m.text)).toEqual(['premier']); // l’historique reste
    p[1].alive = false; // un seul imposteur vivant
    expect(g.canChat(p[2].id)).toBe(false);
    expect(g.sendChat(p[2].id, 'seul')).toMatchObject({ ok: false });
    expect(view(g, p[2].id).me!.chat).toBeUndefined();
  });

  it('retiré à la fin de partie, vidé par une nouvelle partie', () => {
    const { g, reveal, p } = setup();
    reveal();
    g.sendChat(p[0].id, 'avant la fin');
    g.interrupt();
    expect(g.canChat(p[0].id)).toBe(false);
    expect(JSON.stringify(view(g, p[0].id))).not.toContain('avant la fin');
    g.newGame();
    expect(g.chat).toEqual([]);
  });
});

describe('chat privé des imposteurs : messages', () => {
  it('texte brut nettoyé, 200 caractères au plus, vide ou non textuel refusé', () => {
    const { g, reveal, p } = setup();
    reveal();
    expect(g.sendChat(p[0].id, '  <b>salut</b>\n  toi  ').ok).toBe(true);
    expect(g.chat[0].text).toBe('<b>salut</b> toi'); // rendu tel quel, jamais interprété
    expect(g.sendChat(p[0].id, '   ')).toEqual({ ok: false, error: 'Écris un message avant de l’envoyer.' });
    expect(g.sendChat(p[0].id, 42)).toEqual({ ok: false, error: 'Message invalide.' });
    expect(g.sendChat(p[0].id, '😀'.repeat(MAX_CHAT_LENGTH)).ok).toBe(true); // compté en caractères, pas en unités UTF-16
    expect(g.sendChat(p[0].id, 'x'.repeat(MAX_CHAT_LENGTH + 1))).toEqual({
      ok: false,
      error: 'Message trop long (200 caractères maximum).',
    });
  });

  it('garde les 50 derniers messages de la partie, identité figée à l’envoi', () => {
    const { g, reveal, p } = setup();
    reveal();
    for (let i = 1; i <= CHAT_HISTORY + 5; i++) g.sendChat(p[i % 2].id, `m${i}`);
    expect(g.chat).toHaveLength(CHAT_HISTORY);
    expect(g.chat[0].text).toBe('m6');
    expect(g.chat.at(-1)!.text).toBe(`m${CHAT_HISTORY + 5}`);
    expect(new Set(g.chat.map((m) => m.id)).size).toBe(CHAT_HISTORY);
    expect(g.chat.at(-1)).toMatchObject({ playerId: p[1].id, name: 'P1' });
  });
});
