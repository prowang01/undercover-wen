import { describe, it, expect } from 'vitest';
import { Game, cleanText, DEBRIEF_MS, VOTE_MS, DISCOVERY_MS, VICTIM_MS, SHUFFLE_MS } from '../server/game';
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
      const g = new Game(
        'R',
        () => t,
        (n) => k % n,
      );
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
    expect(order.sort()).toEqual(
      g
        .alive()
        .map((p) => p.id)
        .sort(),
    );
    const seen: string[] = [];
    while (g.phase === 'clues') {
      if (g.currentPlayerId) seen.push(g.currentPlayerId);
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
    g.aliveCivils()
      .slice(civ)
      .forEach((p) => (p.alive = false));
    g.aliveImpostors()
      .slice(imp)
      .forEach((p) => (p.alive = false));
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
    expect(JSON.stringify(v)).not.toContain(`${a.id}":"${b.id}`);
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

describe('indices saisis par le joueur', () => {
  const toClues = (n = 6) => {
    const ctx = setup(n, 1);
    ctx.g.setWords('A', 'B');
    clues(ctx.g);
    return ctx;
  };
  const send = (g: Game, text = 'plage') => g.submitClue(g.order[g.currentIdx], g.currentIdx, text);

  it('seul le joueur vivant attendu peut envoyer ; rien n’est écrit sinon', () => {
    const { g } = toClues();
    expect(g.submitClue(g.order[1], 0, 'x').ok).toBe(false);
    expect(g.submitClue('inconnu', 0, 'x').ok).toBe(false);
    expect(g.currentIdx).toBe(0);
    expect(g.clueLog[0].entries.every((e) => e.clue === null && e.skip === null)).toBe(true);
    expect(g.submitClue(g.order[0], 0, 'soleil').ok).toBe(true);
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog[0].entries[0]).toMatchObject({ playerId: g.order[0], clue: 'soleil', skip: null });
  });
  it('refuse une phase qui n’est pas celle des indices', () => {
    const { g } = setup(5, 1);
    g.setWords('A', 'B');
    expect(g.submitClue(g.order[0], 0, 'x').ok).toBe(false); // mélange
  });
  it('valide le texte : vide, espaces, trop long, non-texte ; accepte 80 caractères', () => {
    const { g } = toClues();
    for (const bad of ['', '   ', '\n\t', 42, null, undefined, { a: 1 }, 'a'.repeat(81)])
      expect(g.submitClue(g.order[0], 0, bad).ok, String(bad)).toBe(false);
    expect(g.currentIdx).toBe(0);
    expect(g.submitClue(g.order[0], 0, `  ${'é'.repeat(80)}  `).ok).toBe(true);
    expect(g.clueLog[0].entries[0].clue).toBe('é'.repeat(80));
  });
  it('conserve le texte tel quel (aucune interprétation HTML côté serveur)', () => {
    const { g } = toClues();
    send(g, '<img src=x onerror=alert(1)>');
    expect(g.clueLog[0].entries[0].clue).toBe('<img src=x onerror=alert(1)>');
  });
  it('double envoi et ancienne requête : un seul passage, rien écrit dans un autre tour', () => {
    const { g } = toClues();
    const first = g.order[0];
    expect(g.submitClue(first, 0, 'un').ok).toBe(true);
    expect(g.submitClue(first, 0, 'deux').ok).toBe(false);
    expect(g.submitClue(first, 1, 'trois').ok).toBe(false); // pas son tour
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog[0].entries.map((e) => e.clue)).toEqual(['un', null, null, null, null, null]);
  });
  it('envoi + passage organisateur simultanés : une seule avancée', () => {
    const { g } = toClues();
    expect(g.nextPlayer(0).ok).toBe(true);
    expect(g.submitClue(g.order[0], 0, 'tard').ok).toBe(false);
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog[0].entries[0]).toMatchObject({ clue: null, skip: 'host' });
    // l'inverse : joueur d'abord, organisateur périmé ensuite
    g.submitClue(g.order[1], 1, 'ok');
    expect(g.nextPlayer(1).ok).toBe(true);
    expect(g.currentIdx).toBe(2);
    expect(g.clueLog[0].entries[1].clue).toBe('ok');
  });
  it('un joueur déconnecté garde son tour ; le délai ne redémarre pas', () => {
    const { g, advance } = toClues();
    const dl = g.deadline;
    expect(dl).not.toBeNull();
    g.setConnected(g.order[0], false);
    advance(50_000);
    g.tick();
    g.setConnected(g.order[0], true); // reconnexion
    expect(g.currentIdx).toBe(0);
    expect(g.deadline).toBe(dl);
    expect(g.submitClue(g.order[0], 0, 'de retour').ok).toBe(true);
  });
  it('chaque tour dure 2 minutes : expiration, enregistrement et passage au suivant', () => {
    const { g, advance } = toClues();
    expect(g.deadline! - (g as unknown as { now: () => number }).now()).toBe(120_000);
    advance(119_000);
    g.tick();
    expect(g.currentIdx).toBe(0);
    advance(1_001);
    g.tick();
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog[0].entries[0]).toMatchObject({ clue: null, skip: 'timeout' });
    expect(g.deadline! - (g as unknown as { now: () => number }).now()).toBe(120_000); // nouveau délai complet
    g.tick();
    expect(g.currentIdx).toBe(1); // un second tick ne saute personne
  });
  it('envoi refusé une fois le délai écoulé', () => {
    const { g, advance } = toClues();
    advance(120_001);
    expect(send(g).ok).toBe(false);
    g.tick();
    expect(g.currentIdx).toBe(1);
  });
  it('expiration + passage organisateur : une seule avancée', () => {
    const { g, advance } = toClues();
    advance(120_001);
    g.tick(); // expiration
    expect(g.nextPlayer(0).ok).toBe(true); // organisateur périmé
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog[0].entries[1].skip).toBeNull();
  });
  it('après le dernier passage : plus de chrono, seul l’organisateur ouvre la victime', () => {
    const { g, advance } = toClues(4);
    for (let i = 0; i < 4; i++) expect(send(g, `i${i}`).ok).toBe(true);
    expect(g.phase).toBe('clues');
    expect(g.currentIdx).toBe(4);
    expect(g.deadline).toBeNull();
    advance(500_000);
    g.tick();
    expect(g.phase).toBe('clues');
    expect(g.submitClue(g.order[3], 4, 'x').ok).toBe(false);
    expect(g.nextPlayer(4).ok).toBe(true);
    expect(g.phase).toBe('victim');
  });
  it('l’organisateur peut passer tout le monde : motif enregistré', () => {
    const { g } = toClues(3);
    g.nextPlayer(0);
    g.nextPlayer(1);
    g.nextPlayer(2);
    expect(g.phase).toBe('clues');
    expect(g.clueLog[0].entries.every((e) => e.skip === 'host')).toBe(true);
    g.nextPlayer(3);
    expect(g.phase).toBe('victim');
  });
  it('un ancien chrono n’agit jamais après remise à zéro ni sur la partie suivante', () => {
    const { g, advance } = toClues();
    const armed = g.deadline!;
    g.restartGame();
    expect(g.deadline).toBeNull();
    expect(g.clueLog).toEqual([]);
    advance(500_000);
    g.tick(armed);
    expect(g.phase).toBe('lobby');
    // nouvelle partie, nouveau tour 0 : l'ancien chrono armé ne le touche pas
    expect(g.start().ok).toBe(true);
    g.setWords('C', 'D');
    clues(g);
    const fresh = g.deadline!;
    expect(fresh).not.toBe(armed);
    g.tick(armed);
    expect(g.currentIdx).toBe(0);
    expect(g.deadline).toBe(fresh);
  });
  it('un chrono armé pour un tour précédent n’avance pas le tour suivant', () => {
    const { g, advance } = toClues();
    const armed = g.deadline!;
    advance(10_000);
    send(g); // tour 1 démarre avec une échéance plus lointaine
    advance(110_001); // l'ancienne échéance est dépassée, pas la nouvelle
    g.tick(armed);
    expect(g.currentIdx).toBe(1);
  });
});

describe('historique public des indices', () => {
  const toClues = (n = 5, imp = 1) => {
    const ctx = setup(n, imp);
    ctx.g.setWords('A', 'B');
    clues(ctx.g);
    return ctx;
  };
  it('enregistre ordre prévu, identité, indices et motifs', () => {
    const { g } = toClues(4);
    const planned = [...g.order];
    expect(g.clueLog[0].round).toBe(1);
    expect(g.clueLog[0].entries.map((e) => e.playerId)).toEqual(planned);
    g.submitClue(g.order[0], 0, 'chaud');
    g.nextPlayer(1);
    const e = g.clueLog[0].entries;
    expect(e[0]).toMatchObject({ name: g.player(planned[0])!.name, animal: g.player(planned[0])!.animal, clue: 'chaud', skip: null });
    expect(e[1]).toMatchObject({ clue: null, skip: 'host' });
    expect(e[2]).toMatchObject({ clue: null, skip: null });
  });
  it('un joueur éliminé ensuite reste dans l’historique ; les manches s’empilent ; l’ordre n’est pas recalculé', () => {
    const { g } = setup(7, 1);
    g.setWords('A', 'B');
    clues(g);
    const order1 = [...g.order];
    while (g.phase === 'clues') g.nextPlayer();
    const civ = g.aliveCivils()[0];
    g.pickVictim(g.aliveImpostors()[0].id, civ.id);
    g.confirmVictim(g.aliveImpostors()[0].id);
    expect(g.player(civ.id)!.alive).toBe(false);
    expect(g.order).toEqual(order1); // numéros conservés pendant débrief et vote
    g.skipDebrief();
    expect(g.order).toEqual(order1);
    g.closeVote();
    expect(g.phase).toBe('words');
    g.setWords('C', 'D');
    expect(g.clueLog).toHaveLength(2);
    expect(g.clueLog[0].entries.map((e) => e.playerId)).toEqual(order1);
    expect(g.clueLog[1].round).toBe(2);
    expect(g.clueLog[1].entries.map((e) => e.playerId)).not.toContain(civ.id);
  });
  it('une nouvelle partie dans le même salon efface l’historique', () => {
    const { g } = toClues();
    g.nextPlayer(0);
    g.restartGame();
    expect(g.clueLog).toEqual([]);
    g.start();
    expect(viewFor(g, { kind: 'visitor' }, 0).clueLog).toEqual([]);
  });
  it('rien de secret dans l’historique envoyé à un visiteur ou à un joueur', () => {
    const { g } = toClues(5, 2);
    g.submitClue(g.order[0], 0, 'plage');
    const json = JSON.stringify(viewFor(g, { kind: 'visitor' }, 0).clueLog);
    expect(json).not.toMatch(/impostor|civil|"word"|Désert/);
    expect(Object.keys(viewFor(g, { kind: 'visitor' }, 0).clueLog[0].entries[0]).sort()).toEqual([
      'animal',
      'clue',
      'name',
      'playerId',
      'skip',
    ]);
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

describe('interruption de la partie par l’organisateur', () => {
  const phases: [string, (g: Game) => void][] = [
    ['mots', () => {}],
    ['mélange', (g) => void g.setWords('A', 'B')],
    [
      'indices',
      (g) => {
        g.setWords('A', 'B');
        clues(g);
      },
    ],
    [
      'victime',
      (g) => {
        g.setWords('A', 'B');
        clues(g);
        while (g.phase === 'clues') g.nextPlayer();
      },
    ],
    [
      'débrief',
      (g) => {
        toVote(g);
        g.phase = 'debrief';
      },
    ],
    ['vote', (g) => toVote(g)],
  ];
  for (const [name, go] of phases) {
    it(`depuis « ${name} » : fin immédiate, sans gagnant, sans élimination ni dépouillement`, () => {
      const { g, advance } = setup(7, 2);
      go(g);
      const aliveBefore = g.alive().map((p) => p.id);
      if (g.phase === 'vote') g.vote(g.alive()[0].id, g.alive()[1].id);
      const announcement = g.announcement;
      expect(g.interrupt().ok).toBe(true);
      expect(g.phase).toBe('ended');
      expect(g.winner).toBeNull();
      expect(g.endReason).toBe('interrupted');
      expect(g.deadline).toBeNull();
      expect(g.alive().map((p) => p.id)).toEqual(aliveBefore);
      expect(g.announcement).toBe(announcement); // aucun dépouillement
      expect(g.players.every((p) => !p.revealed)).toBe(true);
      advance(1_000_000);
      g.tick(); // aucun chrono ne reprend
      expect(g.phase).toBe('ended');
      expect(g.endReason).toBe('interrupted');
    });
  }
  it('refusée au salon et après la fin ; doubles clics et requêtes périmées sans effet', () => {
    const g = new Game('X');
    for (let i = 0; i < 4; i++) g.join(`P${i}`, ANIMAL_IDS[i]);
    expect(g.interrupt().ok).toBe(false);
    g.start();
    expect(g.interrupt(g.gameIndex + 1).ok).toBe(false);
    expect(g.phase).toBe('words');
    expect(g.interrupt(g.gameIndex).ok).toBe(true);
    expect(g.interrupt(g.gameIndex).ok).toBe(false);
  });
  it('plus aucune action de jeu après l’interruption ; historique et mots conservés pour la révélation', () => {
    const { g } = setup(6, 1);
    g.setWords('A', 'B');
    clues(g);
    g.submitClue(g.order[0], 0, 'indice');
    g.interrupt();
    expect(g.submitClue(g.order[1], 1, 'x').ok).toBe(false);
    expect(g.nextPlayer().ok).toBe(false);
    expect(g.vote(g.alive()[0].id, null).ok).toBe(false);
    expect(g.pickVictim(g.aliveImpostors()[0].id, g.aliveCivils()[0].id).ok).toBe(false);
    expect(g.startDebriefRound().ok).toBe(false);
    expect(g.setWords('C', 'D').ok).toBe(false);
    const v = viewFor(g, { kind: 'visitor' }, 0);
    expect(v.endReason).toBe('interrupted');
    expect(v.winner).toBeNull();
    expect(v.reveal!.history).toEqual([{ round: 1, civil: 'A', impostor: 'B' }]);
    expect(v.clueLog[0].entries[0].clue).toBe('indice');
    expect(Object.keys(v.reveal!.roles)).toHaveLength(6);
  });
  it('« Nouvelle partie » dans le même salon ; un ancien chrono ne touche pas la suivante', () => {
    const { g, advance } = setup(6, 1);
    g.setWords('A', 'B');
    clues(g);
    const armed = g.deadline!;
    const ids = g.players.map((p) => p.id);
    g.interrupt();
    expect(g.newGame().ok).toBe(true);
    expect(g.players.map((p) => p.id)).toEqual(ids);
    expect(g.endReason).toBeNull();
    expect(g.clueLog).toEqual([]);
    g.start();
    g.setWords('C', 'D');
    clues(g);
    advance(1000);
    g.tick(armed);
    expect(g.currentIdx).toBe(0);
    expect(g.phase).toBe('clues');
  });
  it('une victoire normale reste distincte', () => {
    const { g } = setup(5, 1);
    civilsWin(g);
    expect(g.endReason).toBe('victory');
    expect(g.interrupt().ok).toBe(false);
  });
});

describe('manche « débrief et vote uniquement »', () => {
  /** 8 joueurs, 2 imposteurs : un vote sans élimination mène à la manche 2, partie non terminée. */
  const betweenRounds = () => {
    const ctx = setup(8, 2);
    toVote(ctx.g);
    ctx.g.closeVote();
    expect(ctx.g.phase).toBe('words');
    return ctx;
  };
  it('refusé hors entre-manches : salon, premiers mots, phases actives, après la fin', () => {
    const { g } = setup(8, 2);
    expect(g.round).toBe(1);
    expect(g.startDebriefRound().ok).toBe(false); // premier round : pas de rôles révélés
    g.setWords('A', 'B');
    expect(g.startDebriefRound().ok).toBe(false); // mélange
    clues(g);
    expect(g.startDebriefRound().ok).toBe(false);
    const e = setup(5, 1);
    civilsWin(e.g);
    expect(e.g.startDebriefRound().ok).toBe(false);
    expect(viewFor(e.g, { kind: 'host' }, 0).canDebriefOnly).toBe(false);
  });
  it('conserve rôles, mots, éliminations et historiques ; manche avancée une seule fois ; directement en débrief', () => {
    const { g } = betweenRounds();
    expect(viewFor(g, { kind: 'host' }, 0).canDebriefOnly).toBe(true);
    const roles = g.players.map((p) => p.role);
    const alive = g.players.map((p) => p.alive);
    const history = JSON.parse(JSON.stringify(g.history));
    const logLen = g.clueLog.length;
    const first = JSON.stringify(g.clueLog);
    expect(g.round).toBe(2);
    expect(g.startDebriefRound(2).ok).toBe(true);
    expect(g.round).toBe(2);
    expect(g.phase).toBe('debrief');
    expect(g.debriefOnly).toBe(true);
    expect(g.players.map((p) => p.role)).toEqual(roles);
    expect(g.players.map((p) => p.alive)).toEqual(alive);
    expect(g.currentWords).toEqual({ civil: 'Plage', impostor: 'Désert' });
    expect(g.players.every((p) => p.word === (p.role === 'civil' ? 'Plage' : 'Désert'))).toBe(true);
    expect(g.history).toEqual(history);
    expect(g.order).toEqual([]);
    expect(g.victimPicks.size).toBe(0);
    expect(g.clueLog).toHaveLength(logLen + 1);
    expect(JSON.stringify(g.clueLog.slice(0, logLen))).toBe(first);
    expect(g.clueLog[logLen]).toEqual({ round: 2, debriefOnly: true, entries: [] }); // aucun passage inventé
  });
  it('lancement unique : double commande et commande périmée refusées, un seul chrono', () => {
    const { g, advance } = betweenRounds();
    expect(g.startDebriefRound(1).ok).toBe(false); // périmée
    expect(g.startDebriefRound(2).ok).toBe(true);
    const dl = g.deadline;
    advance(5000);
    expect(g.startDebriefRound(2).ok).toBe(false);
    expect(g.startDebriefRound().ok).toBe(false);
    expect(g.deadline).toBe(dl);
    expect(g.clueLog.filter((r) => r.round === 2)).toHaveLength(1);
    expect(dl! - (g as unknown as { now: () => number }).now() + 5000).toBe(DEBRIEF_MS);
  });
  it('aucun chrono d’indices ni de victime ; débrief → vote par expiration', () => {
    const { g, advance } = betweenRounds();
    g.startDebriefRound();
    expect(g.nextPlayer().ok).toBe(false);
    expect(g.submitClue(g.alive()[0].id, 0, 'x').ok).toBe(false);
    expect(g.pickVictim(g.aliveImpostors()[0].id, g.aliveCivils()[0].id).ok).toBe(false);
    advance(DEBRIEF_MS - 1);
    g.tick();
    expect(g.phase).toBe('debrief');
    advance(2);
    g.tick();
    expect(g.phase).toBe('vote');
    expect(g.debriefOnly).toBe(true);
    expect(g.deadline! - (g as unknown as { now: () => number }).now()).toBe(VOTE_MS);
  });
  it('« Passer au vote » et prolongation réutilisent les commandes existantes', () => {
    const { g } = betweenRounds();
    g.startDebriefRound();
    expect(g.extendDebrief().ok).toBe(true);
    expect(g.skipDebrief().ok).toBe(true);
    expect(g.phase).toBe('vote');
  });
  it('le vote existant résout : élimination, puis nouveau choix possible ; victoire via la règle unique', () => {
    const { g } = betweenRounds();
    g.startDebriefRound();
    g.skipDebrief();
    const imp = g.aliveImpostors()[0];
    g.alive().forEach((p) => g.vote(p.id, p.id === imp.id ? null : imp.id)); // clôture anticipée
    expect(g.phase).toBe('words');
    expect(g.round).toBe(3);
    expect(g.debriefOnly).toBe(false);
    expect(g.announcement).toMatchObject({ kind: 'vote', outcome: 'eliminated', eliminatedId: imp.id });
    expect(g.canDebriefOnly()).toBe(true); // nouveau choix
    expect(g.startDebriefRound(3).ok).toBe(true);
    expect(g.round).toBe(3);
    expect(g.clueLog.map((r) => r.round)).toEqual([1, 2, 3]);
  });
  it('une manche normale reste possible ; les mots sont redemandés', () => {
    const { g } = betweenRounds();
    expect(g.setWords('X', 'Y').ok).toBe(true);
    expect(g.debriefOnly).toBe(false);
    expect(g.phase).toBe('discovery');
  });
  it('ne contourne pas la victoire : imposteurs au moins aussi nombreux → fin immédiate, aucun vote en plus', () => {
    const { g } = setup(4, 1);
    toVote(g); // 2 civils / 1 imposteur
    g.closeVote();
    expect(g.canDebriefOnly()).toBe(true);
    g.startDebriefRound();
    g.skipDebrief();
    const [a, b] = g.aliveCivils();
    const imp = g.aliveImpostors()[0];
    g.vote(imp.id, a.id);
    g.vote(b.id, a.id);
    g.vote(a.id, null);
    expect(g.phase).toBe('ended'); // 1 civil / 1 imposteur
    expect(g.winner).toBe('impostor');
    expect(g.endReason).toBe('victory');
    expect(g.startDebriefRound().ok).toBe(false);
  });
  it('la reconnexion retrouve phase et échéance réelles (vue serveur)', () => {
    const { g, advance } = betweenRounds();
    g.startDebriefRound();
    const dl = g.deadline;
    advance(30_000);
    g.setConnected(g.alive()[0].id, false);
    g.setConnected(g.alive()[0].id, true);
    const v = viewFor(g, { kind: 'player', id: g.alive()[0].id }, 0);
    expect(v.phase).toBe('debrief');
    expect(v.deadline).toBe(dl);
    expect(v.debriefOnly).toBe(true);
    expect(v.me!.word).toBe(g.alive()[0].word);
  });
});

describe('garder ou changer les mots (manche normale)', () => {
  const between = () => {
    const ctx = setup(8, 2);
    toVote(ctx.g); // mots « Plage » (civils) / « Désert » (imposteurs)
    ctx.g.closeVote();
    expect(ctx.g.phase).toBe('words');
    return ctx;
  };
  it('première manche : saisie obligatoire, aucune paire à réutiliser', () => {
    const { g } = setup(8, 2);
    expect(g.reuseWords().ok).toBe(false);
    expect(g.reusableWords()).toBeNull();
    expect(g.setWords('', 'B').ok).toBe(false);
    expect(g.phase).toBe('words');
  });
  it('garder : paire relue côté serveur, sans inversion, rôles et manche inchangés', () => {
    const { g } = between();
    expect(g.reusableWords()).toEqual({ civil: 'Plage', impostor: 'Désert' });
    const roles = g.players.map((p) => [p.role, p.alive]);
    expect(g.reuseWords(2).ok).toBe(true);
    expect(g.round).toBe(2);
    expect(g.phase).toBe('clues'); // directement aux indices : ni mélange ni découverte
    expect(g.currentIdx).toBe(0);
    expect(g.rolesRevealed).toBe(true);
    expect(g.players.map((p) => [p.role, p.alive])).toEqual(roles);
    for (const p of g.players) expect(p.word).toBe(p.role === 'civil' ? 'Plage' : 'Désert');
    expect(g.history.map((h) => [h.round, h.civil, h.impostor])).toEqual([
      [1, 'Plage', 'Désert'],
      [2, 'Plage', 'Désert'],
    ]);
    expect(g.order).toHaveLength(g.alive().length);
  });
  it('une seule action : ordre, historique de manche et chrono du premier tour', () => {
    const { g, advance } = between();
    const now = (g as unknown as { now: () => number }).now();
    g.reuseWords();
    expect(g.phase).toBe('clues');
    expect(g.deadline).toBe(now + 120_000);
    expect(g.clueLog.at(-1)).toMatchObject({ round: 2, debriefOnly: false });
    expect(g.clueLog.at(-1)!.entries.map((e) => e.playerId)).toEqual(g.order);
    expect(g.order).toHaveLength(g.alive().length);
    advance(120_001);
    g.tick(); // l'expiration du tour 1 fonctionne
    expect(g.currentIdx).toBe(1);
    expect(g.clueLog.at(-1)!.entries[0].skip).toBe('timeout');
  });
  it('lancement unique et commandes périmées', () => {
    const { g } = between();
    expect(g.reuseWords(1).ok).toBe(false);
    expect(g.reuseWords(2).ok).toBe(true);
    const dl = g.deadline;
    expect(g.reuseWords(2).ok).toBe(false);
    expect(g.setWords('X', 'Y').ok).toBe(false);
    expect(g.deadline).toBe(dl);
    expect(g.phase).toBe('clues');
    expect(g.history).toHaveLength(2);
    expect(g.clueLog.filter((r) => r.round === 2)).toHaveLength(1);
  });
  it('changer : saisie invalide ou abandonnée ne touche pas la paire active ; anciennes manches intactes', () => {
    const { g } = between();
    expect(g.setWords('Plage', 'plage').ok).toBe(false);
    expect(g.setWords('', 'Z').ok).toBe(false);
    expect(g.reusableWords()).toEqual({ civil: 'Plage', impostor: 'Désert' });
    expect(g.setWords('Chat', 'Chien').ok).toBe(true);
    expect(g.history.map((h) => [h.round, h.civil, h.impostor])).toEqual([
      [1, 'Plage', 'Désert'],
      [2, 'Chat', 'Chien'],
    ]);
    for (const p of g.players) expect(p.word).toBe(p.role === 'civil' ? 'Chat' : 'Chien');
  });
  it('après une manche changée puis terminée, la nouvelle paire devient la paire active', () => {
    const { g } = between();
    g.setWords('Chat', 'Chien');
    g.phase = 'vote';
    g.closeVote();
    expect(g.phase).toBe('words');
    expect(g.reusableWords()).toEqual({ civil: 'Chat', impostor: 'Chien' });
  });
  it('après une ou plusieurs manches « débrief et vote », la paire reste réutilisable', () => {
    const { g } = between();
    g.startDebriefRound();
    g.skipDebrief();
    g.closeVote();
    expect(g.phase).toBe('words');
    g.startDebriefRound();
    g.skipDebrief();
    g.closeVote();
    expect(g.round).toBe(4);
    expect(g.reusableWords()).toEqual({ civil: 'Plage', impostor: 'Désert' });
    expect(g.reuseWords(4).ok).toBe(true);
    expect(g.history.map((h) => h.round)).toEqual([1, 4]); // les manches sans indices n'ajoutent rien
    for (const p of g.players) expect(p.word).toBe(p.role === 'civil' ? 'Plage' : 'Désert');
  });
  it('refusé après une victoire, hors préparation, et après interruption', () => {
    const { g } = setup(5, 1);
    civilsWin(g);
    expect(g.reuseWords().ok).toBe(false);
    const h = between();
    h.g.interrupt();
    expect(h.g.reuseWords().ok).toBe(false);
    const c = setup(8, 2);
    c.g.setWords('A', 'B');
    expect(c.g.reuseWords().ok).toBe(false); // mélange
  });
  it('nouvelle partie : la paire de la partie passée est effacée', () => {
    const { g } = between();
    g.interrupt();
    g.newGame();
    expect(g.reusableWords()).toBeNull();
    g.start();
    expect(g.reuseWords().ok).toBe(false);
    expect(viewFor(g, { kind: 'host' }, 0).host!.reusableWords).toBeNull();
    expect(g.setWords('N1', 'N2').ok).toBe(true);
    expect(g.phase).toBe('shuffle'); // premier round : mélange initial rejoué
  });
  it('confidentialité : la paire réutilisable n’est visible que de l’organisateur', () => {
    const { g } = between();
    const civ = g.aliveCivils()[0];
    const host = viewFor(g, { kind: 'host' }, 0);
    expect(host.host!.reusableWords).toEqual({ civil: 'Plage', impostor: 'Désert' });
    for (const who of [{ kind: 'visitor' as const }, { kind: 'player' as const, id: civ.id }]) {
      const json = JSON.stringify(viewFor(g, who, 0));
      expect(json).not.toMatch(/Plage|Désert|reusableWords/);
    }
    g.reuseWords();
    expect(JSON.stringify(viewFor(g, { kind: 'visitor' }, 0).clueLog)).not.toMatch(/Plage|Désert/);
  });
});

describe('présence : états de jeu et de connexion indépendants', () => {
  it('une déconnexion ne change ni vie, ni rôle, ni victoire, ni tour ; diffusée à tous', () => {
    const { g } = setup(6, 1);
    g.setWords('A', 'B');
    clues(g);
    const p = g.player(g.order[0])!;
    const snapshot = { alive: g.alive().length, role: p.role, idx: g.currentIdx, deadline: g.deadline, win: g.evaluateVictory() };
    g.setConnected(p.id, false);
    expect(p.alive).toBe(true);
    expect(g.alive()).toHaveLength(snapshot.alive);
    expect(p.role).toBe(snapshot.role);
    expect(g.currentIdx).toBe(snapshot.idx); // son tour n'est pas passé
    expect(g.deadline).toBe(snapshot.deadline);
    expect(g.evaluateVictory()).toBe(snapshot.win);
    for (const who of [{ kind: 'host' as const }, { kind: 'visitor' as const }, { kind: 'player' as const, id: g.order[1] }]) {
      const v = viewFor(g, who, 0).players.find((x) => x.id === p.id)!;
      expect(v.connected).toBe(false);
      expect(v.alive).toBe(true);
    }
  });
  it('les quatre combinaisons vivant/éliminé × connecté/déconnecté, sans rôle dans les données publiques', () => {
    const { g } = setup(6, 1);
    const [a, b, c, d] = g.players;
    c.alive = false;
    d.alive = false;
    g.setConnected(b.id, false);
    g.setConnected(d.id, false);
    const pub = viewFor(g, { kind: 'player', id: a.id }, 0).players;
    const st = (id: string) => pub.find((x) => x.id === id)!;
    expect([st(a.id), st(b.id), st(c.id), st(d.id)].map((x) => [x.alive, x.connected])).toEqual([
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ]);
    expect(pub.every((x) => x.revealedRole === undefined)).toBe(true); // rien de caché
  });
  it('la reconnexion d’un éliminé ne le ressuscite pas', () => {
    const { g } = setup(6, 1);
    const p = g.aliveCivils()[0];
    p.alive = false;
    g.setConnected(p.id, false);
    g.setConnected(p.id, true);
    expect(p.alive).toBe(false);
    expect(g.player(p.id)!.connected).toBe(true);
  });
});

describe('cleanText (pseudos, mots, indices)', () => {
  it('remplace les caractères de contrôle et réduit les espaces', () => {
    expect(cleanText('  a\u0000b\u001fc\u007fd \n\t e  ', 50)).toBe('a b c d e');
  });
  it('tronque à la longueur maximale et rejette ce qui n’est pas du texte', () => {
    expect(cleanText('abcdef', 3)).toBe('abc');
    expect(cleanText(42, 10)).toBe('');
  });
});
