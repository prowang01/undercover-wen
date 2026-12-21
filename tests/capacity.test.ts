import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { Game } from '../server/game';
import { ANIMALS, ANIMAL_IDS } from '../shared/animals';
import { MAX_PLAYERS } from '../shared/types';

describe('capacité de 25 joueurs', () => {
  it('limite explicite, catalogue suffisant, IDs uniques et portrait présent pour chaque animal', () => {
    expect(MAX_PLAYERS).toBe(25);
    expect(new Set(ANIMAL_IDS).size).toBe(ANIMAL_IDS.length);
    expect(new Set(ANIMALS.map((a) => a.name)).size).toBe(ANIMALS.length);
    expect(ANIMAL_IDS.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
    for (const id of ANIMAL_IDS) {
      expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/); // sert tel quel de nom de fichier et d’URL
      expect(existsSync(`public/assets/wen/animaux/${id}.webp`), id).toBe(true);
    }
  });

  it('configuration : 25 accepté, 26 refusé avec un message qui donne la limite', () => {
    const g = new Game('X');
    expect(g.configure(MAX_PLAYERS, Game.maxImpostorsFor(MAX_PLAYERS)).ok).toBe(true);
    expect(Game.maxImpostorsFor(MAX_PLAYERS)).toBe(12);
    const r = g.configure(MAX_PLAYERS + 1, 1);
    expect(r).toEqual({ ok: false, error: 'Le nombre maximal de joueurs doit être entre 3 et 25.' });
    expect(g.maxPlayers).toBe(MAX_PLAYERS); // réglage précédent conservé
  });

  it('25 joueurs avec 25 animaux distincts, le 26e est refusé, la partie se lance', () => {
    const g = new Game('X');
    g.configure(MAX_PLAYERS, 6);
    for (let i = 0; i < MAX_PLAYERS; i++) expect(g.join(`P${i}`, ANIMAL_IDS[i]).ok).toBe(true);
    expect(new Set(g.players.map((p) => p.animal)).size).toBe(MAX_PLAYERS);
    expect(g.joinStatus()).toBe('full');
    expect(g.join('Trop', 'renard')).toEqual({ ok: false, error: 'Ce salon est complet.' });
    expect(g.players.length).toBe(MAX_PLAYERS);
    expect(g.start().ok).toBe(true);
    expect(g.players.filter((p) => p.role === 'impostor').length).toBe(6);
    expect(g.players.filter((p) => p.role === 'civil').length).toBe(19);
  });

  it('un animal déjà pris reste refusé quand le catalogue dépasse la capacité', () => {
    const g = new Game('X');
    g.configure(5, 1);
    expect(g.join('A', 'tigre').ok).toBe(true);
    expect(g.join('B', 'tigre')).toEqual({ ok: false, error: 'Cet animal est déjà pris.' });
  });
});
