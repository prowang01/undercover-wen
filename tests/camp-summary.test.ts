import { describe, it, expect } from 'vitest';
import { campSummary } from '../src/camp';
import { Game } from '../server/game';
import { viewFor } from '../server/views';
import { ANIMAL_IDS } from '../shared/animals';

describe('compteur du camp', () => {
  const game = (n: number) => {
    const g = new Game('C');
    for (let i = 0; i < n; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
    g.setImpostors(1);
    g.start();
    return g;
  };
  const text = (g: Game) => campSummary(viewFor(g, { kind: 'visitor' }, 0).players);

  it('pluriels, un vivant déconnecté reste en jeu, les quatre combinaisons', () => {
    const g = game(5);
    expect(text(g)).toBe('5 en jeu · 0 éliminé');
    g.players[1].connected = false; // vivant déconnecté
    expect(text(g)).toBe('5 en jeu · 0 éliminé');
    g.players[2].alive = false; // éliminé connecté
    expect(text(g)).toBe('4 en jeu · 1 éliminé');
    g.players[3].alive = false;
    g.players[3].connected = false; // éliminé déconnecté
    expect(text(g)).toBe('3 en jeu · 2 éliminés');
    const pub = viewFor(g, { kind: 'host' }, 0).players;
    expect(pub.map((p) => [p.alive, p.connected]).slice(0, 4)).toEqual([
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ]);
  });
  it('ne compte que les participants (ni organisateur, ni visiteurs) et se remet à zéro avec une nouvelle partie', () => {
    const g = game(4);
    g.players[0].alive = false;
    expect(text(g)).toBe('3 en jeu · 1 éliminé');
    g.interrupt();
    g.newGame();
    expect(text(g)).toBe('4 en jeu · 0 éliminé');
  });
});
