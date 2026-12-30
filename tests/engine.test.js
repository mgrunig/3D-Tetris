import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, MODES, PIECES, CLEAR_MS, gravityMs, rotateCells } from '../src/engine.js';

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function fillLayer(game, y, except = []) {
  for (let z = 0; z < game.d; z++) {
    for (let x = 0; x < game.w; x++) {
      if (!except.some(([ex, ez]) => ex === x && ez === z)) game.grid[game.index(x, y, z)] = 1;
    }
  }
}

const key = (cells) => cells.map((c) => c.map((v) => v + 0).join()).sort().join('|');

test('Drehungen bleiben auf dem Raster und vier davon ergeben die Identität', () => {
  for (const p of PIECES) {
    for (const axis of [0, 1, 2]) {
      for (const dir of [1, -1]) {
        let cells = p.cells;
        for (let i = 0; i < 4; i++) {
          cells = rotateCells(cells, p.pivot, axis, dir);
          assert.ok(cells.flat().every(Number.isInteger), `${p.name} Achse ${axis}`);
        }
        assert.equal(key(cells), key(p.cells));
      }
    }
  }
});

test('Die beiden Schrauben sind spiegelbildlich und nicht ineinander drehbar', () => {
  const normal = (cells) => {
    const min = [0, 1, 2].map((i) => Math.min(...cells.map((c) => c[i])));
    return key(cells.map((c) => c.map((v, i) => v - min[i])));
  };
  const seen = new Set();
  const open = [PIECES[6].cells];
  while (open.length) {
    const cells = open.pop();
    if (seen.has(normal(cells))) continue;
    seen.add(normal(cells));
    for (const axis of [0, 1, 2]) open.push(rotateCells(cells, PIECES[6].pivot, axis, 1));
  }
  assert.equal(seen.size, 12);
  assert.ok(!seen.has(normal(PIECES[7].cells)));
});

test('Jeder Stein erscheint in jedem Modus gültig', () => {
  for (const mode of Object.keys(MODES)) {
    for (const type of MODES[mode].pieces) {
      const g = new Game(mode);
      g.spawn(type);
      assert.equal(g.over, false);
      assert.ok(g.worldCells().every(([, y]) => y < g.h));
    }
  }
});

test('Wände begrenzen die Bewegung', () => {
  const g = new Game('normal');
  g.spawn(1);
  let n = 0;
  while (g.move(1, 0)) n++;
  assert.ok(n > 0 && n < g.w);
  assert.equal(Math.max(...g.worldCells().map(([x]) => x)), g.w - 1);
});

test('Hard Drop räumt eine volle Schicht ab und lässt Darüberliegendes nachrutschen', () => {
  const events = [];
  const g = new Game('normal', { onEvent: (type, data) => events.push([type, data]) });
  g.spawn(1);
  const hole = g.worldCells().map(([x, , z]) => [x, z]);
  fillLayer(g, 0, hole);
  g.grid[g.index(0, 1, 0)] = 3;
  g.hardDrop();
  assert.equal(g.layers, 1);
  assert.deepEqual(g.clearing, [0]);
  assert.equal(g.move(1, 0), false, 'während der Räumung gesperrt');
  g.tick(CLEAR_MS);
  assert.equal(g.at(0, 0, 0), 3);
  assert.equal(g.layerCount(0), 1);
  assert.equal(g.layerCount(1), 0);
  assert.ok(events.some(([type]) => type === 'collapse'));
});

test('Komplett geleerter Schacht gibt den Bonus', () => {
  const g = new Game('normal');
  g.spawn(1);
  fillLayer(g, 0, g.worldCells().map(([x, , z]) => [x, z]));
  const distance = g.dropDistance();
  g.hardDrop();
  assert.equal(g.score, 2 * distance + 100 + 1500);
});

test('Halten ist pro Stein nur einmal möglich', () => {
  const g = new Game('normal');
  const first = g.piece.type;
  assert.equal(g.hold(), true);
  assert.equal(g.held, first);
  assert.equal(g.hold(), false);
  g.hardDrop();
  assert.equal(g.hold(), true);
  assert.equal(g.piece.type, first);
});

test('Dauerndes Drehen verhindert das Einrasten nicht', () => {
  const g = new Game('normal');
  g.spawn(2);
  let locked = false;
  g.emit = (type) => { if (type === 'lock') locked = true; };
  for (let i = 0; i < 3000 && !locked; i++) {
    g.rotate(i % 3, 1);
    g.tick(50);
  }
  assert.equal(locked, true);
});

test('Fallgeschwindigkeit steigt mit dem Level', () => {
  for (let l = 1; l < 12; l++) assert.ok(gravityMs(l + 1) < gravityMs(l));
});

test('Zufällige Partien enden sauber und verletzen keine Invarianten', () => {
  for (const mode of Object.keys(MODES)) {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const g = new Game(mode, { rng });
      let steps = 0;
      while (!g.over && steps++ < 20000) {
        const r = Math.floor(rng() * 9);
        if (r < 4) g.move([1, -1, 0, 0][r], [0, 0, 1, -1][r]);
        else if (r < 7) g.rotate(r - 4, rng() < 0.5 ? 1 : -1);
        else if (r === 7) g.hold();
        else g.hardDrop();
        g.tick(100);
        if (g.active) assert.ok(g.fits(g.piece.cells, g.piece.pos));
      }
      assert.equal(g.over, true, `${mode} Seed ${seed}`);
    }
  }
});
