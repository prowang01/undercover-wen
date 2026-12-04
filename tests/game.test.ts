import { describe, it, expect } from 'vitest';
import { Game, VOTE_MS, DISCOVERY_MS, VICTIM_MS, SHUFFLE_MS } from '../server/game';
import { viewFor } from '../server/views';
import { ANIMAL_IDS } from '../shared/animals';

function setup(n = 6, imp = 2) {
  let t = 1_000_000;
  const g = new Game('TEST', () => t);
  const advance = (ms: number) => (t += ms);
  for (let i = 0; i < n; i++) expect(g.join(`P${i}`, ANIMAL_IDS[i]).ok).toBe(true);
  g.setImpostors(imp);
  expect(g.start().ok).toBe(true);
  (g as unknown as { adv: (ms: number) => number }).adv = advance;
  return { g, advance };
}
/** Fait écouler la découverte de 10 s : passage automatique aux indices. */
const clues = (g: Game) => {
  const adv = (g as unknown as { adv: (ms: number) => number }).adv;
  if (g.phase === 'shuffle') {
    adv(SHUFFLE_MS + 1);
    g.tick();
  }
  expect(g.phase).toBe('discovery');
  adv(DISCOVERY_MS + 1);
  g.tick();
  expect(g.phase).toBe('clues');
};
const toVote = (g: Game) => {
  expect(g.setWords('Plage', 'Désert').ok).toBe(true);
  clues(g);
  while (g.phase === 'clues') g.nextPlayer();
  const civ = g.aliveCivils()[0];
  g.aliveImpostors().forEach((i) => expect(g.pickVictim(i.id, civ.id).ok).toBe(true));
  expect(g.confirmVictim(g.aliveImpostors()[0].id).ok).toBe(true);
  expect(g.phase).toBe('debrief');
  g.skipDebrief();
  expect(g.phase).toBe('vote');
};

/** Mène une partie (1 imposteur) jusqu'à la victoire des civils par un vote. */
const civilsWin = (g: Game) => {
  toVote(g);
  const imp = g.aliveImpostors()[0];
  g.alive().forEach((p) => p.id !== imp.id && g.vote(p.id, imp.id));
  g.closeVote();
  expect(g.phase).toBe('ended');
  expect(g.winner).toBe('civil');
};

describe('lobby', () => {
  it('refuse un animal ou un pseudo déjà pris', () => {
    const g = new Game('X');
    expect(g.join('Ana', 'renard').ok).toBe(true);
    expect(g.join('Bob', 'renard').ok).toBe(false);
    expect(g.join('ana', 'loup').ok).toBe(false);
  });
  it('exige strictement plus de civils au lancement', () => {
    const g = new Game('X');
    for (let i = 0; i < 4; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
    g.setImpostors(2);
    expect(g.start().ok).toBe(false);
    g.setImpostors(1);
    expect(g.start().ok).toBe(true);
  });
});

describe('votes', () => {
  it('un vote confirmé est verrouillé ; le vote blanc est explicite et ne cible personne', () => {
    const { g } = setup();
    toVote(g);
    const [a, b, c] = g.alive();
    expect(g.vote(a.id, b.id).ok).toBe(true);
    expect(g.vote(a.id, c.id).ok).toBe(false); // verrouillé côté serveur
    expect(g.votes.get(a.id)).toBe(b.id);
    expect(g.vote(b.id, null).ok).toBe(true); // vote blanc
    expect(g.vote(b.id, c.id).ok).toBe(false);
    expect(g.votes.get(b.id)).toBeNull();
    expect(g.votes.size).toBe(2);
    expect(g.vote(c.id, c.id).ok).toBe(false); // pas soi-même
    expect(g.vote(c.id, c.id).ok).toBe(false);
  });
  it('résultats : votes blancs et absences comptés séparément', () => {
    const { g } = setup(8, 2);
    toVote(g); // 7 survivants
    const al = g.alive();
    g.vote(al[0].id, al[1].id);
    g.vote(al[2].id, al[1].id);
    g.vote(al[4].id, al[1].id);
    g.vote(al[3].id, null); // blanc
    // al[1], al[5], al[6] : aucune confirmation = absence
    g.closeVote();
    expect(g.announcement).toMatchObject({ kind: 'vote', outcome: 'eliminated', blank: 1, absent: 3 });
    expect((g.announcement as { tally: Record<string, number> }).tally).toEqual({ [al[1].id]: 3 });
  });
  it('un seul vote contre un joueur suffit malgré de nombreux votes blancs', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const al = g.alive();
    g.vote(al[0].id, al[1].id);
    for (let i = 2; i < 6; i++) g.vote(al[i].id, null);
    g.closeVote();
    expect(g.announcement).toMatchObject({ outcome: 'eliminated', eliminatedId: al[1].id, blank: 4 });
    expect(al[1].alive).toBe(false);
  });
  it('tous votes blancs : aucun vote contre un joueur, aucune élimination', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const al = g.alive();
    for (let i = 0; i < 4; i++) g.vote(al[i].id, null);
    const before = g.alive().length;
    g.closeVote();
    expect(g.announcement).toMatchObject({ outcome: 'none', blank: 4 });
    expect(g.alive().length).toBe(before);
  });
  it('clôture anticipée : tous les survivants confirmés (blancs compris), résolution unique', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const al = g.alive();
    al.slice(0, -1).forEach((p, i) => expect(g.vote(p.id, i === 0 ? al[1].id : null).ok).toBe(true));
    expect(g.phase).toBe('vote'); // un survivant n'a pas confirmé
    expect(g.vote(al[al.length - 1].id, null).ok).toBe(true);
    expect(g.phase).not.toBe('vote');
    expect(g.announcement).toMatchObject({ outcome: 'eliminated', eliminatedId: al[1].id, absent: 0 });
    expect(g.alive().length).toBe(al.length - 1);
    expect(g.closeVote().ok).toBe(false); // pas de double dépouillement
  });
  it('vote blanc inférieur à la tête : le joueur en tête est éliminé', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const al = g.alive();
    g.vote(al[0].id, al[1].id);
    g.vote(al[2].id, al[1].id);
    g.vote(al[3].id, null);
    g.closeVote();
    expect(al[1].alive).toBe(false);
  });
  it('expiration : une sélection non confirmée (jamais envoyée) est une absence de vote', () => {
    const { g, advance } = setup(8, 2);
    toVote(g);
    advance(VOTE_MS + 1);
    g.tick();
    expect(g.announcement).toMatchObject({ outcome: 'none', blank: 0, absent: 7 });
  });
  it('vote tardif refusé après l’échéance', () => {
    const { g, advance } = setup(8, 2);
    toVote(g);
    advance(VOTE_MS + 1);
    expect(g.vote(g.alive()[0].id, g.alive()[1].id).ok).toBe(false);
  });
  it('refuse les votes hors phase et des éliminés', () => {
    const { g } = setup();
    expect(g.vote(g.players[0].id, g.players[1].id).ok).toBe(false);
    toVote(g);
    const dead = g.players.find((p) => !p.alive)!;
    expect(g.vote(dead.id, g.alive()[0].id).ok).toBe(false);
  });
  it('élimine le plus voté et révèle son rôle', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const al = g.alive();
    const target = al[0];
    al.slice(1, 4).forEach((p) => g.vote(p.id, target.id));
    g.closeVote();
    expect(target.alive).toBe(false);
    expect(target.revealed).toBe(true);
  });
  it('égalité en tête entre joueurs : aucune élimination, sans second tour', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const [a, b, c, d, e] = g.alive();
    g.vote(a.id, b.id);
    g.vote(b.id, a.id);
    g.vote(c.id, null);
    g.vote(d.id, null);
    g.vote(e.id, null);
    const before = g.alive().length;
    g.closeVote();
    expect(g.announcement).toMatchObject({ kind: 'vote', outcome: 'tie' });
    expect(g.alive().length).toBe(before);
    expect(g.phase).toBe('words');
  });
  it('aucun vote : aucune élimination', () => {
    const { g, advance } = setup(8, 2);
    toVote(g);
    advance(VOTE_MS + 1);
    g.tick();
    expect(g.announcement).toMatchObject({ outcome: 'none' });
  });
});

describe('victime des imposteurs (unanimité)', () => {
  const toVictim = (n = 8, imp = 2) => {
    const ctx = setup(n, imp);
    ctx.g.setWords('A', 'B');
    clues(ctx.g);
    while (ctx.g.phase === 'clues') ctx.g.nextPlayer();
    expect(ctx.g.phase).toBe('victim');
    expect(ctx.g.deadline).not.toBeNull();
    return ctx;
  };
  it('seuls les imposteurs vivants choisissent un civil vivant', () => {
    const { g } = toVictim(6, 2);
    const civ = g.aliveCivils()[0];
    const imp = g.aliveImpostors()[0];
    expect(g.pickVictim(civ.id, civ.id).ok).toBe(false);
    expect(g.pickVictim(imp.id, imp.id).ok).toBe(false);
    expect(g.pickVictim(imp.id, civ.id).ok).toBe(true);
  });
  it('unanimité : compteurs 1/2 puis 2/2 ; la sélection seule ne clôture pas ; validation par un seul imposteur', () => {
    const { g } = toVictim();
    const [i1, i2] = g.aliveImpostors();
    const [c1, c2] = g.aliveCivils();
    g.pickVictim(i1.id, c1.id);
    expect(g.victimTally()).toEqual({ [c1.id]: 1 });
    expect(g.unanimousTarget()).toBeNull();
    expect(g.confirmVictim(i1.id).ok).toBe(false); // pas d'unanimité
    g.pickVictim(i2.id, c2.id);
    expect(g.unanimousTarget()).toBeNull(); // désaccord
    g.pickVictim(i2.id, c1.id); // modification
    expect(g.victimTally()).toEqual({ [c1.id]: 2 });
    expect(g.unanimousTarget()).toBe(c1.id);
    expect(g.phase).toBe('victim'); // toujours ouverte
    expect(g.confirmVictim(g.aliveCivils()[0].id).ok).toBe(false); // un civil ne valide pas
    expect(g.confirmVictim(i2.id).ok).toBe(true); // un seul imposteur suffit
    expect(c1.alive).toBe(false);
    expect(g.phase).toBe('debrief');
    expect(g.announcement).toMatchObject({ kind: 'victim', victimId: c1.id });
  });
  it('échéance avec unanimité : la cible est éliminée', () => {
    const { g, advance } = toVictim();
    const c = g.aliveCivils()[2];
    g.aliveImpostors().forEach((i) => g.pickVictim(i.id, c.id));
    advance(VICTIM_MS + 1);
    g.tick();
    expect(c.alive).toBe(false);
    expect(g.phase).toBe('debrief');
  });
  it('échéance sans unanimité ou sans vote : tirage uniforme parmi les civils vivants', () => {
    const { g, advance } = toVictim();
    const [i1, i2] = g.aliveImpostors();
    const civils = g.aliveCivils();
    g.pickVictim(i1.id, civils[0].id);
    g.pickVictim(i2.id, civils[1].id);
    advance(VICTIM_MS + 1);
    g.tick();
    const dead = g.players.filter((p) => !p.alive);
    expect(dead).toHaveLength(1);
    expect(dead[0].role).toBe('civil');
    // aucun vote du tout
    const ctx = toVictim();
    ctx.advance(VICTIM_MS + 1);
    ctx.g.tick();
    expect(ctx.g.players.filter((p) => !p.alive)).toHaveLength(1);
    expect(ctx.g.players.find((p) => !p.alive)!.role).toBe('civil');
    expect(ctx.g.phase).toBe('debrief');
  });
  it('le tirage est uniforme (rng injecté, tous les civils possibles)', () => {
    const hits = new Set<string>();
    for (let k = 0; k < 40; k++) {
      let t = 0;
      const g = new Game('R', () => t, (n) => k % n);
      for (let i = 0; i < 6; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
      g.setImpostors(2);
      g.start();
      g.setWords('A', 'B');
      t += SHUFFLE_MS + 1;
      g.tick();
      t += DISCOVERY_MS + 1;
      g.tick();
      while (g.phase === 'clues') g.nextPlayer();
      const civils = g.aliveCivils().map((p) => p.id);
      t += VICTIM_MS + 1;
      g.tick();
      hits.add(String(civils.indexOf(g.players.find((p) => !p.alive)!.id)));
    }
    expect(hits.size).toBe(4); // les 4 civils sont atteignables
  });
  it('imposteur éliminé : ne vote plus et ne compte plus au dénominateur', () => {
    const { g } = toVictim(8, 3);
    const [i1, i2, i3] = g.aliveImpostors();
    i3.alive = false; // éliminé par un vote précédent
    const c = g.aliveCivils()[0];
    expect(g.pickVictim(i3.id, c.id).ok).toBe(false);
    g.pickVictim(i1.id, c.id);
    expect(g.unanimousTarget()).toBeNull();
    g.pickVictim(i2.id, c.id);
    expect(g.unanimousTarget()).toBe(c.id); // 2/2, pas 2/3
    const v = viewFor(g, { kind: 'player', id: i1.id }, 0).me!.victim!;
    expect(v.total).toBe(2);
    expect(viewFor(g, { kind: 'player', id: i3.id }, 0).me!.victim).toBeUndefined();
  });
  it('validation juste avant l’échéance, puis expiration : une seule résolution', () => {
    const { g, advance } = toVictim();
    const [i1, i2] = g.aliveImpostors();
    const c = g.aliveCivils()[0];
    g.pickVictim(i1.id, c.id);
    g.pickVictim(i2.id, c.id);
    advance(VICTIM_MS - 1);
    expect(g.confirmVictim(i1.id).ok).toBe(true);
    advance(5);
    g.tick(); // l'expiration arrive après : sans effet
    expect(g.players.filter((p) => !p.alive)).toHaveLength(1);
    expect(g.phase).toBe('debrief');
    expect(g.confirmVictim(i2.id).ok).toBe(false);
  });
  it('validation à l’instant de l’échéance : refusée, le tirage de fin s’applique une fois', () => {
    const { g, advance } = toVictim();
    const [i1, i2] = g.aliveImpostors();
    const c = g.aliveCivils()[0];
    g.pickVictim(i1.id, c.id);
    g.pickVictim(i2.id, c.id);
    advance(VICTIM_MS);
    expect(g.confirmVictim(i1.id).ok).toBe(false);
    expect(g.pickVictim(i1.id, null).ok).toBe(false);
    g.tick();
    expect(c.alive).toBe(false); // unanimité conservée
    expect(g.players.filter((p) => !p.alive)).toHaveLength(1);
    g.tick();
    expect(g.players.filter((p) => !p.alive)).toHaveLength(1);
  });

});

describe('découverte et ordre des indices', () => {
  it('rien n’est distribué avant « Lancer le round », puis 10 s de découverte automatique', () => {
    const { g, advance } = setup(6, 2);
    expect(g.phase).toBe('words');
    expect(g.players.every((p) => p.word === null)).toBe(true);
    g.setWords('A', 'B');
    expect(g.phase).toBe('shuffle'); // mise en scène du premier round, rôles déjà attribués une fois
    expect(g.players.every((p) => p.word !== null)).toBe(true);
    advance(SHUFFLE_MS + 1);
    g.tick();
    expect(g.phase).toBe('discovery');
    advance(DISCOVERY_MS - 100);
    g.tick();
    expect(g.phase).toBe('discovery');
    advance(200);
    g.tick();
    expect(g.phase).toBe('clues');
    expect(g.currentIdx).toBe(0);
  });
  it('un nouveau round ne redistribue pas les rôles et efface les anciens mots', () => {
    const { g } = setup(8, 2);
    const roles = g.players.map((p) => p.role);
    toVote(g);
    g.closeVote(); // personne n'a voté : aucune élimination
    expect(g.phase).toBe('words');
    expect(g.round).toBe(2);
    expect(g.players.map((p) => p.role)).toEqual(roles);
    expect(g.players.every((p) => p.word === null)).toBe(true);
  });
  it('chaque survivant passe exactement une fois, ordre fixe pendant le round', () => {
    const { g } = setup(7, 2);
    g.setWords('A', 'B');
    clues(g);
    const order = [...g.order];
    expect(new Set(order).size).toBe(7);
    expect(order.sort()).toEqual(g.alive().map((p) => p.id).sort());
    const seen: string[] = [];
    while (g.phase === 'clues') {
      seen.push(g.currentPlayerId!);
      g.nextPlayer();
    }
    expect(seen).toEqual(g.order);
    expect(g.phase).toBe('victim');
  });
  it('premiers joueurs : jamais deux fois de suite, répartis sur toute la partie', () => {
    const { g } = setup(6, 1);
    const firsts: string[] = [];
    for (let r = 0; r < 12; r++) {
      g.phase = 'words';
      g.setWords(`A${r}`, `B${r}`);
      firsts.push(g.order[0]);
    }
    for (let i = 1; i < firsts.length; i++) expect(firsts[i]).not.toBe(firsts[i - 1]);
    const counts = g.players.map((p) => firsts.filter((f) => f === p.id).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(counts.every((c) => c === 2)).toBe(true);
  });
  it('les éliminés sont exclus des tirages', () => {
    const { g } = setup(6, 1);
    const dead = g.aliveCivils().slice(0, 2);
    dead.forEach((p) => (p.alive = false)); // 3 civils / 1 imposteur : la partie continue
    for (let r = 0; r < 10; r++) {
      g.phase = 'words';
      expect(g.setWords(`A${r}`, `B${r}`).ok).toBe(true);
      expect(g.order).toHaveLength(4);
      dead.forEach((p) => expect(g.order).not.toContain(p.id));
    }
  });
});

describe('victoire (règle unique, joueurs vivants)', () => {
  const state = (civ: number, imp: number) => {
    const { g } = setup(6, 2);
    g.aliveCivils().slice(civ).forEach((p) => (p.alive = false));
    g.aliveImpostors().slice(imp).forEach((p) => (p.alive = false));
    return g;
  };
  it('aucun imposteur vivant → civils', () => {
    expect(state(4, 0).evaluateVictory()).toBe('civil');
    expect(state(1, 0).evaluateVictory()).toBe('civil');
  });
  it('1 civil / 1 imposteur → imposteurs', () => expect(state(1, 1).evaluateVictory()).toBe('impostor'));
  it('2 civils / 2 imposteurs → imposteurs', () => expect(state(2, 2).evaluateVictory()).toBe('impostor'));
  it('2 civils / 1 imposteur → poursuite', () => expect(state(2, 1).evaluateVictory()).toBeNull());
  it('3 civils / 2 imposteurs → poursuite ; imposteurs > civils → imposteurs', () => {
    expect(state(3, 2).evaluateVictory()).toBeNull();
    expect(state(1, 2).evaluateVictory()).toBe('impostor');
  });
  it('un joueur déconnecté reste vivant et compte', () => {
    const g = state(2, 1);
    g.aliveCivils().forEach((p) => g.setConnected(p.id, false));
    expect(g.evaluateVictory()).toBeNull();
    const g2 = state(1, 1);
    g2.alive().forEach((p) => g2.setConnected(p.id, false));
    expect(g2.evaluateVictory()).toBe('impostor');
  });
  it('dernier imposteur éliminé par le vote → civils, fin immédiate', () => {
    const { g } = setup(4, 1);
    civilsWin(g);
    expect(g.deadline).toBeNull();
    expect(g.endReason).toBe('victory');
  });
  it('égalité atteinte après l’attaque → fin immédiate, ni débrief ni vote', () => {
    const { g } = setup(5, 2); // 3 civils / 2 imposteurs
    g.setWords('A', 'B');
    clues(g);
    while (g.phase === 'clues') g.nextPlayer();
    const c = g.aliveCivils()[0];
    g.aliveImpostors().forEach((i) => g.pickVictim(i.id, c.id));
    g.confirmVictim(g.aliveImpostors()[0].id); // 2 civils / 2 imposteurs
    expect(g.phase).toBe('ended');
    expect(g.winner).toBe('impostor');
    expect(g.deadline).toBeNull();
    expect(g.announcement).toMatchObject({ kind: 'victim', victimId: c.id });
    expect(g.vote(g.alive()[0].id, g.alive()[1].id).ok).toBe(false);
    expect(g.skipDebrief().ok).toBe(false);
  });
  it('1 civil / 1 imposteur après l’attaque (3 joueurs) → imposteurs', () => {
    const { g } = setup(3, 1);
    g.setWords('A', 'B');
    clues(g);
    while (g.phase === 'clues') g.nextPlayer();
    g.pickVictim(g.aliveImpostors()[0].id, g.aliveCivils()[0].id);
    g.confirmVictim(g.aliveImpostors()[0].id);
    expect(g.phase).toBe('ended');
    expect(g.winner).toBe('impostor');
  });
  it('égalité atteinte après un vote éliminant un civil → fin immédiate, pas de nouveau round', () => {
    const { g } = setup(6, 2); // 4 civils / 2 imposteurs ; après l'attaque 3 / 2
    toVote(g);
    const civ = g.aliveCivils()[0];
    g.alive().forEach((p) => p.id !== civ.id && g.vote(p.id, civ.id)); // 2 civils / 2 imposteurs
    g.closeVote();
    expect(g.phase).toBe('ended');
    expect(g.winner).toBe('impostor');
    expect(g.round).toBe(1); // aucun round suivant
    expect(g.setWords('C', 'D').ok).toBe(false);
  });
  it('aucune élimination par le vote : la victoire est tout de même vérifiée', () => {
    const { g, advance } = setup(7, 2);
    toVote(g); // 4 civils / 2 imposteurs après l'attaque
    expect(g.phase).toBe('vote');
    advance(VOTE_MS + 1);
    g.tick();
    expect(g.phase).toBe('words');
  });
  it('plus aucune action ni chrono après la fin ; résolution unique', () => {
    const { g, advance } = setup(4, 1);
    civilsWin(g);
    const winner = g.winner;
    expect(g.nextPlayer().ok).toBe(false);
    expect(g.closeVote().ok).toBe(false);
    expect(g.confirmVictim(g.players[0].id).ok).toBe(false);
    expect(g.pickVictim(g.players[0].id, g.players[1].id).ok).toBe(false);
    expect(g.extendDebrief().ok).toBe(false);
    advance(10 * 60_000);
    g.tick();
    g.tick();
    expect(g.phase).toBe('ended');
    expect(g.winner).toBe(winner);
  });
  it('plus de commande de fin manuelle', () => {
    const { g } = setup();
    expect((g as unknown as { endGame?: unknown }).endGame).toBeUndefined();
  });
});

describe('confidentialité', () => {
  it('un civil ne reçoit ni rôles, ni mots des autres, ni infos hôte', () => {
    const { g } = setup(6, 2);
    g.setWords('MOTCIVIL', 'MOTIMPO');
    clues(g);
    const civ = g.aliveCivils()[0];
    const json = JSON.stringify(viewFor(g, { kind: 'player', id: civ.id }, 0));
    expect(json).toContain('MOTCIVIL');
    expect(json).not.toContain('MOTIMPO');
    expect(json).not.toContain('"host"');
    expect(json).not.toContain('impostor"'); // aucun rôle d'impostor exposé
    expect(json).not.toContain(civ.token);
  });
  it('un imposteur voit ses coéquipiers mais pas le mot des civils', () => {
    const { g } = setup(6, 2);
    g.setWords('MOTCIVIL', 'MOTIMPO');
    clues(g);
    const [i1, i2] = g.aliveImpostors();
    const v = viewFor(g, { kind: 'player', id: i1.id }, 0);
    expect(v.me?.teammates).toEqual([i2.id]);
    expect(JSON.stringify(v)).not.toContain('MOTCIVIL');
  });
  it('les civils ne voient pas les choix de victime ; l’hôte oui', () => {
    const { g } = setup(6, 2);
    g.setWords('A', 'B');
    clues(g);
    while (g.phase === 'clues') g.nextPlayer();
    const [i1] = g.aliveImpostors();
    const c = g.aliveCivils()[0];
    g.pickVictim(i1.id, c.id);
    const civView = viewFor(g, { kind: 'player', id: g.aliveCivils()[1].id }, 0);
    expect(civView.me?.teamPicks).toEqual({});
    expect(civView.me?.victim).toBeUndefined();
    expect(civView.host).toBeUndefined();
    expect(viewFor(g, { kind: 'host' }, 0).host?.victim?.tally[c.id]).toBe(1);
    expect(viewFor(g, { kind: 'host' }, 0).host?.victimPicks[i1.id]).toBe(c.id);
  });
  it('pas de décompte ni de votes des autres pendant le vote', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const [a, b, c] = g.alive();
    g.vote(a.id, b.id);
    const v = viewFor(g, { kind: 'player', id: c.id }, 0);
    expect(v.me?.myVote).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain(a.id + '":"' + b.id);
    expect(v.announcement).toMatchObject({ kind: 'victim' });
  });
  it('rôle d’une victime nocturne non révélé ; rôle d’un éliminé par vote révélé', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const victim = g.players.find((p) => !p.alive)!;
    const v1 = viewFor(g, { kind: 'visitor' }, 0);
    expect(v1.players.find((p) => p.id === victim.id)?.revealedRole).toBeUndefined();
  });
});

describe('capacité et paramètres du salon', () => {
  it('refuse un joueur au-delà de la capacité (serveur)', () => {
    const g = new Game('X');
    expect(g.configure(3, 1).ok).toBe(true);
    for (let i = 0; i < 3; i++) expect(g.join(`P${i}`, ANIMAL_IDS[i]).ok).toBe(true);
    expect(g.joinStatus()).toBe('full');
    const r = g.join('Extra', ANIMAL_IDS[5]);
    expect(r.ok).toBe(false);
  });
  it('refuse une capacité inférieure au nombre d’inscrits', () => {
    const g = new Game('X');
    for (let i = 0; i < 5; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
    expect(g.configure(4, 1).ok).toBe(false);
    expect(g.configure(5, 1).ok).toBe(true);
  });
  it('valide imposteurs par rapport à la capacité', () => {
    const g = new Game('X');
    expect(g.configure(10, 5).ok).toBe(false);
    expect(g.configure(10, 4).ok).toBe(true);
    expect(g.configure(2, 1).ok).toBe(false);
  });
  it('lance avant que le salon soit plein, ou explique pourquoi pas', () => {
    const g = new Game('X');
    g.configure(12, 3);
    for (let i = 0; i < 4; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
    expect(g.startIssue()).toMatch(/imposteur/);
    expect(g.start().ok).toBe(false);
    g.configure(12, 1);
    expect(g.startIssue()).toBeNull();
    expect(g.start().ok).toBe(true);
  });
  it('indique le manque de joueurs', () => {
    const g = new Game('X');
    g.join('A', 'renard');
    expect(g.startIssue()).toMatch(/au moins 3/);
  });
  it('aucun nouveau joueur après lancement', () => {
    const { g } = setup(4, 1);
    expect(g.joinStatus()).toBe('started');
    expect(g.join('Late', ANIMAL_IDS[10]).ok).toBe(false);
  });
});

describe('mélange initial et nouvelle partie', () => {
  it('aucun rôle ni mot envoyé aux joueurs pendant le mélange, révélés ensuite', () => {
    const { g } = setup(6, 2);
    const imp = g.aliveImpostors()[0];
    let v = viewFor(g, { kind: 'player', id: imp.id }, 0);
    expect(v.me!.role).toBeNull(); // phase « words » du round 1 : pas encore révélé
    g.setWords('MOTCIVIL', 'MOTIMPO');
    expect(g.phase).toBe('shuffle');
    v = viewFor(g, { kind: 'player', id: imp.id }, 0);
    expect(v.me).toMatchObject({ role: null, word: null, teammates: [] });
    expect(JSON.stringify(v)).not.toContain('MOTIMPO');
    clues(g);
    v = viewFor(g, { kind: 'player', id: imp.id }, 0);
    expect(v.me!.role).toBe('impostor');
    expect(v.me!.word).toBe('MOTIMPO');
    expect(v.me!.teammates).toHaveLength(1);
  });
  it('le mélange se joue une fois par partie ; les rôles restent identiques entre rounds', () => {
    const { g } = setup(8, 2);
    const roles = g.players.map((p) => p.role);
    toVote(g); // round 1 (avec mélange)
    g.closeVote();
    expect(g.round).toBe(2);
    g.setWords('C', 'D');
    expect(g.phase).toBe('discovery'); // pas de nouveau mélange
    expect(g.players.map((p) => p.role)).toEqual(roles);
    expect(viewFor(g, { kind: 'player', id: g.players[0].id }, 0).me!.role).toBe(g.players[0].role);
  });
  it('reconnexion pendant le mélange : aucun redémarrage de chrono ni redistribution', () => {
    const { g, advance } = setup(6, 2);
    g.setWords('A', 'B');
    const dl = g.deadline;
    const roles = g.players.map((p) => p.role);
    advance(500);
    g.setConnected(g.players[0].id, false);
    g.setConnected(g.players[0].id, true);
    expect(g.deadline).toBe(dl);
    expect(g.phase).toBe('shuffle');
    expect(g.players.map((p) => p.role)).toEqual(roles);
  });
  it('nouvelle partie : tout est remis à zéro, joueurs et réglages conservés', () => {
    const { g, advance } = setup(4, 1);
    toVote(g);
    expect(g.newGame().ok).toBe(false); // seulement après la fin
    const imp = g.aliveImpostors()[0];
    g.alive().forEach((p) => p.id !== imp.id && g.vote(p.id, imp.id));
    g.closeVote();
    expect(g.winner).toBe('civil');
    const ids = g.players.map((p) => p.id);
    const tokens = g.players.map((p) => p.token);
    const { code, adminToken } = g;
    expect(g.newGame().ok).toBe(true);
    expect(g.phase).toBe('lobby');
    expect([g.code, g.adminToken]).toEqual([code, adminToken]);
    expect(g.players.map((p) => p.id)).toEqual(ids);
    expect(g.players.map((p) => p.token)).toEqual(tokens);
    expect(g.players.every((p) => p.alive && p.role === null && p.word === null && !p.revealed)).toBe(true);
    expect(g.impostorCount).toBe(1);
    expect(g.round).toBe(0);
    expect(g.history).toEqual([]);
    expect(g.votes.size + g.victimPicks.size + g.firstCounts.size).toBe(0);
    expect(g.deadline).toBeNull();
    expect(g.announcement).toBeNull();
    expect(g.winner).toBeNull();
    advance(DISCOVERY_MS * 3);
    g.tick(); // aucun ancien chrono ne reprend
    expect(g.phase).toBe('lobby');
    // deuxième partie : nouveau tirage, nouveau mélange
    expect(g.start().ok).toBe(true);
    g.setWords('X', 'Y');
    expect(g.phase).toBe('shuffle');
    expect(g.round).toBe(1);
  });
  it('recommencer en cours de partie : même remise à zéro', () => {
    const { g } = setup(6, 2);
    expect(g.restartGame().ok).toBe(true);
    expect(g.phase).toBe('lobby');
    expect(g.restartGame().ok).toBe(false); // déjà en préparation
  });
});

describe('indices confirmés par le joueur', () => {
  const toClues = (n = 6) => {
    const ctx = setup(n, 1);
    ctx.g.setWords('A', 'B');
    clues(ctx.g);
    return ctx;
  };
  it('seul le joueur attendu peut confirmer', () => {
    const { g } = toClues();
    const other = g.order[1];
    expect(g.clueDone(other, 0).ok).toBe(false);
    expect(g.currentIdx).toBe(0);
    expect(g.clueDone(g.order[0], 0).ok).toBe(true);
    expect(g.currentIdx).toBe(1);
  });
  it('double clic du joueur : un seul passage', () => {
    const { g } = toClues();
    const first = g.order[0];
    g.clueDone(first, 0);
    expect(g.clueDone(first, 0).ok).toBe(true); // sans effet
    expect(g.currentIdx).toBe(1);
  });
  it('clic simultané joueur + organisateur : personne n’est sauté', () => {
    const { g } = toClues();
    g.clueDone(g.order[0], 0);
    expect(g.nextPlayer(0).ok).toBe(true); // l'organisateur avait vu l'indice 0 : périmé
    expect(g.currentIdx).toBe(1);
    g.nextPlayer(1); // organisateur d'abord
    expect(g.clueDone(g.order[1], 1).ok).toBe(true); // joueur ensuite : périmé
    expect(g.currentIdx).toBe(2);
  });
  it('l’organisateur peut passer un joueur absent', () => {
    const { g } = toClues();
    g.nextPlayer(0);
    expect(g.currentIdx).toBe(1);
  });
  it('tous passent une fois ; après le dernier, seule la commande organisateur ouvre la victime', () => {
    const { g } = toClues(4);
    const spoken: string[] = [];
    for (let i = 0; i < 4; i++) {
      spoken.push(g.order[g.currentIdx]);
      expect(g.clueDone(g.order[g.currentIdx], g.currentIdx).ok).toBe(true);
    }
    expect(new Set(spoken).size).toBe(4);
    expect(g.phase).toBe('clues'); // pas de passage automatique
    expect(g.currentIdx).toBe(4);
    expect(g.clueDone(g.order[3], 4).ok).toBe(false);
    expect(g.nextPlayer(4).ok).toBe(true);
    expect(g.phase).toBe('victim');
  });
  it('l’organisateur sur le dernier joueur ouvre directement le choix des imposteurs', () => {
    const { g } = toClues(3);
    g.nextPlayer(0);
    g.nextPlayer(1);
    g.nextPlayer(2);
    expect(g.phase).toBe('victim');
  });
});

describe('vote : confidentialité de l’indicateur « a voté »', () => {
  it('expose qui a voté, jamais la cible ni le vote blanc', () => {
    const { g } = setup(8, 2);
    toVote(g);
    const [a, b, c] = g.alive();
    g.vote(a.id, b.id);
    g.vote(b.id, null);
    const v = viewFor(g, { kind: 'player', id: c.id }, 0);
    expect(v.votedIds.sort()).toEqual([a.id, b.id].sort());
    expect(v.me!.myVote).toBeUndefined();
    const own = viewFor(g, { kind: 'player', id: a.id }, 0);
    expect(own.me!.myVote).toBe(b.id);
    expect(JSON.stringify(v)).not.toContain(`"${a.id}":"${b.id}"`);
    expect(viewFor(g, { kind: 'visitor' }, 0).votedIds).toHaveLength(2);
  });
});

describe('carte privée des imposteurs', () => {
  it('coéquipiers connus des seuls imposteurs et de l’organisateur, jamais avant la révélation', () => {
    const { g } = setup(7, 2);
    const [i1, i2] = g.players.filter((p) => p.role === 'impostor');
    const civ = g.players.find((p) => p.role === 'civil')!;
    expect(g.phase).toBe('words');
    expect(viewFor(g, { kind: 'player', id: i1.id }, 0).me!.teammates).toEqual([]);
    g.setWords('Plage', 'Désert');
    if (g.phase === 'shuffle') {
      expect(viewFor(g, { kind: 'player', id: i1.id }, 0).me!.teammates).toEqual([]); // mélange
      const adv = (g as unknown as { adv: (ms: number) => number }).adv;
      adv(SHUFFLE_MS + 1);
      g.tick();
    }
    expect(viewFor(g, { kind: 'player', id: i1.id }, 0).me!.teammates).toEqual([i2.id]);
    expect(viewFor(g, { kind: 'player', id: i2.id }, 0).me!.teammates).toEqual([i1.id]);
    expect(viewFor(g, { kind: 'player', id: civ.id }, 0).me!.teammates).toEqual([]);
    i2.alive = false; // éliminé : reste listé, le client distingue via `alive`
    expect(viewFor(g, { kind: 'player', id: i1.id }, 0).me!.teammates).toEqual([i2.id]);
  });
  it('imposteur seul : liste vide', () => {
    const { g } = setup(5, 1);
    g.setWords('Plage', 'Désert');
    const adv = (g as unknown as { adv: (ms: number) => number }).adv;
    adv(SHUFFLE_MS + 1);
    g.tick();
    const imp = g.aliveImpostors()[0];
    expect(viewFor(g, { kind: 'player', id: imp.id }, 0).me!.teammates).toEqual([]);
  });
});
