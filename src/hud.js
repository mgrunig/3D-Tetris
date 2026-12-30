import { PIECES } from './engine.js';
import { COLORS } from './palette.js';

const $ = (id) => document.getElementById(id);
const number = (n) => n.toLocaleString('de-CH');

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * factor)));
  return `rgb(${ch.join()})`;
}

/** Isometrische Vorschau eines Steins auf einem 2D Canvas. */
function drawPiece(canvas, type, dimmed = false) {
  const ratio = Math.min(devicePixelRatio, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  if (type === null || type === undefined) return;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.globalAlpha = dimmed ? 0.3 : 1;

  const c30 = Math.cos(Math.PI / 6);
  const project = (x, y, z) => [(x - z) * c30, (x + z) * 0.5 - y];
  const cells = [...PIECES[type].cells].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  const corners = cells.flatMap(([x, y, z]) => [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => project(x + i, y + j, z + k)))));
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const size = Math.min((w - 8) / (x1 - x0), (h - 8) / (y1 - y0), h / 3.2);
  const face = (points, color) => {
    ctx.beginPath();
    for (const p of points) {
      const [px, py] = project(...p);
      ctx.lineTo(w / 2 + (px - (x0 + x1) / 2) * size, h / 2 + (py - (y0 + y1) / 2) * size);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(4, 16, 22, .75)';
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  const color = COLORS[type];
  for (const [x, y, z] of cells) {
    face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], shade(color, 1.12));
    face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], shade(color, 0.78));
    face([[x + 1, y, z], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z]], shade(color, 0.55));
  }
}

export class Hud {
  constructor() {
    this.next = [...document.querySelectorAll('#next canvas')];
    this.shownScore = 0;
    this.previewKey = '';
  }

  setGame(game, best) {
    this.game = game;
    this.best = best;
    this.shownScore = 0;
    this.previewKey = '';
    $('gauge').replaceChildren(...Array.from({ length: game.h }, () => {
      const row = document.createElement('i');
      row.append(document.createElement('b'));
      return row;
    }));
  }

  update(dt) {
    const { game } = this;
    const gap = game.score - this.shownScore;
    this.shownScore = Math.abs(gap) < 1 ? game.score : this.shownScore + gap * (1 - Math.exp(-12 * dt));
    $('score').textContent = number(Math.round(this.shownScore));
    $('best').textContent = number(Math.max(this.best, game.score));
    $('level').textContent = game.level;
    $('layers').textContent = game.layers;

    const rows = $('gauge').children;
    for (let y = 0; y < game.h; y++) {
      const fill = game.layerCount(y) / (game.w * game.d);
      const bar = rows[game.h - 1 - y].firstChild;
      bar.style.transform = `scaleX(${fill})`;
      bar.classList.toggle('near', fill >= 0.75);
    }

    const key = [game.queue.slice(0, 3), game.held, game.canHold, innerWidth, innerHeight].join('/');
    if (key !== this.previewKey) {
      this.previewKey = key;
      this.next.forEach((canvas, i) => drawPiece(canvas, game.queue[i]));
      drawPiece($('hold'), game.held, !game.canHold);
    }
  }

  popup(title, points) {
    const el = document.createElement('div');
    el.className = 'popup';
    const strong = document.createElement('strong');
    strong.textContent = title;
    const span = document.createElement('span');
    span.textContent = `+${number(points)}`;
    el.append(strong, span);
    el.addEventListener('animationend', () => el.remove());
    $('popups').append(el);
  }

  toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }
}

export { $, number };
