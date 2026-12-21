import { describe, it, expect } from 'vitest';
import { computeCampLayout } from '../src/camp';
import { MAX_PLAYERS } from '../shared/types';

// Pseudos réalistes, dont deux de 18 et 20 caractères (passent sur plusieurs lignes).
const NAMES =
  'Alex Mei Lina Sam Lou Maximilien-Alexandre Zoé Noah Inès Hugo Chloé Yanis Léa Wen Anne-Sophie_Martin Tom Jade Rayan Emma Nathan Camille Bastien Sarah Kenji Ambre'
    .split(' ')
    .map((n) => [...n.replace('_', ' ')].length);

describe('placement autour du feu à 25 joueurs', () => {
  // Boîtes mesurées dans Chrome : PC 1366×768 pendant les indices et à la hauteur minimale du camp, téléphone 390 px.
  const cases: [string, number, number, boolean][] = [
    ['PC, indices', 953, 586, false],
    ['PC, hauteur minimale', 953, 500, false],
    ['PC 1920×1080', 1450, 850, false],
    ['téléphone 390 px', 366, 741, true],
  ];
  for (const [label, W, H, compact] of cases)
    it(`${label} : anneau sans repli en grille, aucun siège dans le foyer`, () => {
      for (const statusLines of [0, 1, 2]) {
        const l = computeCampLayout(W, H, MAX_PLAYERS, { compact, nameLens: NAMES, statusLines });
        expect(l.grid, `${label}, ${statusLines} ligne(s) de statut`).toBe(false);
        expect(l.seats.length).toBe(MAX_PLAYERS);
        for (const s of l.seats) {
          expect(s.x).toBeGreaterThan(0);
          expect(s.x).toBeLessThan(W);
          // Foyer à (50 %, 52 %) : aucun centre de siège à moins de 60 px.
          expect(Math.hypot(s.x - W / 2, s.y - 0.52 * H)).toBeGreaterThan(60);
        }
      }
    });
});
