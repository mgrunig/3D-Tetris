// Reine Spiellogik ohne DOM und ohne Rendering.
// Koordinaten: x und z spannen den Boden auf, y zeigt nach oben.

/**
 * Pivots sind verdoppelt angegeben, damit auch halbzahlige Drehpunkte ganzzahlig bleiben.
 * Alle drei Komponenten eines Pivots haben dieselbe Parität, sonst würden
 * Drehungen Zellen neben das Raster legen.
 */
export const PIECES = [
  { name: 'I', cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]], pivot: [3, 1, 1] },
  { name: 'O', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], pivot: [1, 1, 1] },
  { name: 'T', cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [0, 0, 1]], pivot: [0, 0, 0] },
  { name: 'L', cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [1, 0, 1]], pivot: [0, 0, 0] },
  { name: 'S', cells: [[-1, 0, 0], [0, 0, 0], [0, 0, 1], [1, 0, 1]], pivot: [0, 0, 0] },
  { name: 'Tripod', cells: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], pivot: [1, 1, 1] },
  { name: 'Schraube links', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 1, 0]], pivot: [1, 1, 1] },
  { name: 'Schraube rechts', cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 1]], pivot: [1, 1, 1] },
];

const FLAT = [0, 1, 2, 3, 4];

export const MODES = {
  easy: { label: 'Einstieg', w: 4, d: 4, h: 12, pieces: FLAT, info: '4 × 4 Schacht, flache Steine' },
  normal: { label: 'Klassisch', w: 5, d: 5, h: 12, pieces: FLAT, info: '5 × 5 Schacht, flache Steine' },
  expert: { label: 'Experte', w: 5, d: 5, h: 12, pieces: [0, 1, 2, 3, 4, 5, 6, 7], info: '5 × 5 Schacht, dazu räumliche Steine' },
};

export const CLEAR_MS = 420;
const BUFFER = 4;
const LOCK_MS = 700;
const MAX_LOCK_RESETS = 12;
const SOFT_DROP_MS = 45;
const LAYERS_PER_LEVEL = 4;
const LAYER_SCORE = [0, 100, 300, 600, 1000];
const FULL_CLEAR_SCORE = 1500;

// Reihenfolge zählt: zuerst an Ort, dann seitlich, erst zuletzt nach oben.
const KICKS = [
  [0, 0, 0],
  [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
  [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
  [2, 0, 0], [-2, 0, 0], [0, 0, 2], [0, 0, -2],
  [0, 1, 0], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1],
  [0, 2, 0],
];

/** 90 Grad Drehung nach Rechte Hand Regel. axis: 0 = x, 1 = y, 2 = z. dir: +1 oder -1. */
export function rotateVector([x, y, z], axis, dir) {
  if (axis === 0) return [x, -dir * z, dir * y];
  if (axis === 1) return [dir * z, y, -dir * x];
  return [-dir * y, dir * x, z];
}

export function rotateCells(cells, pivot, axis, dir) {
  return cells.map((c) => {
    const rel = c.map((v, i) => 2 * v - pivot[i]);
    return rotateVector(rel, axis, dir).map((v, i) => (v + pivot[i]) / 2);
  });
}

export function gravityMs(level) {
  return Math.max(70, 1300 * 0.82 ** (level - 1));
}

export class Game {
  constructor(modeKey = 'normal', { rng = Math.random, onEvent = () => {} } = {}) {
    const mode = MODES[modeKey];
    this.mode = modeKey;
    this.w = mode.w;
    this.d = mode.d;
    this.h = mode.h;
    this.rows = mode.h + BUFFER;
    this.pieceSet = mode.pieces;
    this.rng = rng;
    this.emit = onEvent;

    this.grid = new Uint8Array(this.w * this.d * this.rows);
    this.queue = [];
    this.held = null;
    this.canHold = true;
    this.score = 0;
    this.layers = 0;
    this.combo = 0;
    this.softDrop = false;
    this.clearing = [];
    this.clearTimer = 0;
    this.over = false;
    this.piece = null;
    this.spawn();
  }

  get level() {
    return 1 + Math.floor(this.layers / LAYERS_PER_LEVEL);
  }

  index(x, y, z) {
    return (y * this.d + z) * this.w + x;
  }

  at(x, y, z) {
    return this.grid[this.index(x, y, z)];
  }

  fits(cells, [px, py, pz]) {
    return cells.every(([cx, cy, cz]) => {
      const x = cx + px;
      const y = cy + py;
      const z = cz + pz;
      return x >= 0 && x < this.w && z >= 0 && z < this.d && y >= 0 && y < this.rows
        && this.at(x, y, z) === 0;
    });
  }

  layerCount(y) {
    const start = y * this.w * this.d;
    let n = 0;
    for (let i = start; i < start + this.w * this.d; i++) if (this.grid[i]) n++;
    return n;
  }

  stackHeight() {
    let y = this.rows;
    while (y > 0 && this.layerCount(y - 1) === 0) y--;
    return y;
  }

  fillQueue() {
    while (this.queue.length < 4) {
      const bag = [...this.pieceSet];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      this.queue.push(...bag);
    }
  }

  spawn(type) {
    if (type === undefined) {
      this.fillQueue();
      type = this.queue.shift();
      this.fillQueue();
    }
    const def = PIECES[type];
    const cells = def.cells.map((c) => [...c]);
    const range = (i) => {
      const v = cells.map((c) => c[i]);
      return [Math.min(...v), Math.max(...v)];
    };
    const [x0, x1] = range(0);
    const [z0, z1] = range(2);
    const pos = [
      Math.floor((this.w - (x1 - x0 + 1)) / 2) - x0,
      this.h - 1 - range(1)[1],
      Math.floor((this.d - (z1 - z0 + 1)) / 2) - z0,
    ];
    this.piece = { type, cells, pivot: def.pivot, pos };
    this.fallTimer = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.lowestY = pos[1];

    if (!this.fits(cells, pos)) {
      this.finish();
      return;
    }
    this.emit('spawn', this.piece);
  }

  finish() {
    this.over = true;
    this.emit('gameover');
  }

  get active() {
    return !this.over && this.clearTimer <= 0;
  }

  shifted(dx, dy, dz) {
    const [x, y, z] = this.piece.pos;
    return [x + dx, y + dy, z + dz];
  }

  get grounded() {
    return !this.fits(this.piece.cells, this.shifted(0, -1, 0));
  }

  touchLock() {
    if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimer = 0;
      this.lockResets++;
    }
  }

  move(dx, dz) {
    if (!this.active) return false;
    const pos = this.shifted(dx, 0, dz);
    if (!this.fits(this.piece.cells, pos)) return false;
    this.piece.pos = pos;
    this.touchLock();
    this.emit('move');
    return true;
  }

  rotate(axis, dir) {
    if (!this.active) return false;
    const { cells, pivot } = this.piece;
    const turned = rotateCells(cells, pivot, axis, dir);
    for (const [kx, ky, kz] of KICKS) {
      const pos = this.shifted(kx, ky, kz);
      if (this.fits(turned, pos)) {
        this.piece.cells = turned;
        this.piece.pos = pos;
        this.touchLock();
        this.emit('rotate', { axis, dir });
        return true;
      }
    }
    this.emit('blocked');
    return false;
  }

  dropDistance() {
    let n = 0;
    while (this.fits(this.piece.cells, this.shifted(0, -n - 1, 0))) n++;
    return n;
  }

  hardDrop() {
    if (!this.active) return;
    const n = this.dropDistance();
    this.piece.pos = this.shifted(0, -n, 0);
    this.score += 2 * n;
    this.emit('harddrop', { distance: n });
    this.lock();
  }

  hold() {
    if (!this.active || !this.canHold) return false;
    const previous = this.held;
    this.held = this.piece.type;
    this.canHold = false;
    this.emit('hold');
    this.spawn(previous ?? undefined);
    return true;
  }

  worldCells(dy = 0) {
    const [px, py, pz] = this.piece.pos;
    return this.piece.cells.map(([x, y, z]) => [x + px, y + py + dy, z + pz]);
  }

  lock() {
    const cells = this.worldCells();
    for (const [x, y, z] of cells) this.grid[this.index(x, y, z)] = this.piece.type + 1;
    this.canHold = true;
    this.emit('lock', { cells, type: this.piece.type });

    const full = [];
    for (let y = 0; y < this.rows; y++) if (this.layerCount(y) === this.w * this.d) full.push(y);

    if (full.length === 0) {
      this.combo = 0;
      if (cells.some(([, y]) => y >= this.h)) this.finish();
      else this.spawn();
      return;
    }

    const level = this.level;
    this.combo++;
    const emptied = this.grid.reduce((n, v) => n + (v ? 1 : 0), 0) === full.length * this.w * this.d;
    const points = (LAYER_SCORE[full.length] + (this.combo - 1) * 50 + (emptied ? FULL_CLEAR_SCORE : 0)) * level;
    this.score += points;
    this.layers += full.length;
    this.clearing = full;
    this.clearTimer = CLEAR_MS;
    this.emit('clear', {
      layers: full, points, combo: this.combo, emptied, levelUp: this.level > level,
    });
  }

  collapse() {
    const size = this.w * this.d;
    const cleared = this.clearing;
    // drops[y] = Anzahl Ebenen, um welche die neue Schicht y gefallen ist (für die Animation).
    const drops = new Array(this.rows).fill(0);
    let target = 0;
    for (let y = 0; y < this.rows; y++) {
      if (cleared.includes(y)) continue;
      if (target !== y) this.grid.copyWithin(target * size, y * size, (y + 1) * size);
      drops[target] = y - target;
      target++;
    }
    this.grid.fill(0, target * size);
    this.clearing = [];
    this.emit('collapse', { drops });
    if (this.stackHeight() > this.h) this.finish();
    else this.spawn();
  }

  tick(ms) {
    if (this.over) return;
    if (this.clearTimer > 0) {
      this.clearTimer -= ms;
      if (this.clearTimer <= 0) {
        this.clearTimer = 0;
        this.collapse();
      }
      return;
    }
    if (this.grounded) {
      this.fallTimer = 0;
      this.lockTimer += ms;
      if (this.lockTimer >= LOCK_MS) this.lock();
      return;
    }
    const step = this.softDrop ? Math.min(SOFT_DROP_MS, gravityMs(this.level)) : gravityMs(this.level);
    this.fallTimer += ms;
    while (this.fallTimer >= step && !this.grounded) {
      this.fallTimer -= step;
      this.piece.pos = this.shifted(0, -1, 0);
      if (this.softDrop) this.score++;
      if (this.piece.pos[1] < this.lowestY) {
        this.lowestY = this.piece.pos[1];
        this.lockTimer = 0;
        this.lockResets = 0;
      }
    }
  }
}
