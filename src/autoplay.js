import { rotateCells } from './engine.js';

/** Alle unterschiedlichen Orientierungen eines Steins. */
function orientations(piece) {
  const seen = new Map();
  const open = [piece.cells];
  while (open.length) {
    const cells = open.pop();
    const key = cells.map((c) => c.join()).sort().join('|');
    if (seen.has(key)) continue;
    seen.set(key, cells);
    for (const axis of [0, 1, 2]) open.push(rotateCells(cells, piece.pivot, axis, 1));
  }
  return [...seen.values()];
}

function rate(game, cells) {
  const filled = new Set(cells.map(([x, y, z]) => game.index(x, y, z)));
  const has = (x, y, z) => game.at(x, y, z) !== 0 || filled.has(game.index(x, y, z));
  let holes = 0;
  let heights = 0;
  const perLayer = new Array(game.rows).fill(0);
  for (let z = 0; z < game.d; z++) {
    for (let x = 0; x < game.w; x++) {
      let top = 0;
      for (let y = game.rows - 1; y >= 0; y--) {
        if (has(x, y, z)) {
          perLayer[y]++;
          top ||= y + 1;
        } else if (top) holes++;
      }
      heights += top * top;
    }
  }
  const full = perLayer.filter((n) => n === game.w * game.d).length;
  return full * 60 - holes * 14 - heights * 0.6;
}

/** Bester Zug für den aktuellen Stein. Nur für die Vorführung hinter dem Menü. */
export function bestPlacement(game) {
  const { piece } = game;
  let best = null;
  for (const cells of orientations(piece)) {
    for (let x = -2; x < game.w + 2; x++) {
      for (let z = -2; z < game.d + 2; z++) {
        let y = piece.pos[1];
        if (!game.fits(cells, [x, y, z])) continue;
        while (game.fits(cells, [x, y - 1, z])) y--;
        const score = rate(game, cells.map((c) => [c[0] + x, c[1] + y, c[2] + z]));
        if (!best || score > best.score) best = { score, cells, x, z };
      }
    }
  }
  return best;
}

export class Autoplay {
  constructor(game) {
    this.game = game;
    this.wait = 500;
    this.placed = null;
  }

  tick(ms) {
    const { game } = this;
    if (!game.active || (this.wait -= ms) > 0) return;
    if (this.placed !== game.piece) {
      const best = bestPlacement(game);
      if (best) {
        game.piece.cells = best.cells;
        game.piece.pos = [best.x, game.piece.pos[1], best.z];
      }
      this.placed = game.piece;
      this.wait = 450;
    } else {
      game.hardDrop();
      this.wait = 350;
    }
  }
}
