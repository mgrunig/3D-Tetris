import { Game, MODES } from './engine.js';
import { View } from './scene.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Autoplay } from './autoplay.js';
import { Hud, $, number } from './hud.js';

const STORE_KEY = '3d-tetris';

function loadStore() {
  const defaults = { best: {}, mode: 'normal', muted: false, music: true, layerColors: false };
  try {
    const data = { ...defaults, ...JSON.parse(localStorage.getItem(STORE_KEY)) };
    if (!MODES[data.mode]) data.mode = defaults.mode;
    return data;
  } catch {
    return defaults;
  }
}

const store = loadStore();
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Privater Modus oder gesperrter Speicher: das Spiel läuft auch ohne Bestenliste.
  }
}

let state = 'menu'; // menu | playing | paused | over
let game;
let autoplay = null;

const view = new View($('stage'));
view.layerColors = store.layerColors;
const hud = new Hud();
const sound = new Sound(store);
const input = new Input({
  canvas: $('stage'),
  pads: $('pads'),
  view,
  onAction: act,
  isPlaying: () => state === 'playing',
});

const CLEAR_NAMES = ['', 'Schicht', 'Doppelschicht', 'Dreifachschicht', 'Tetris!'];

function onEvent(type, data) {
  // Der Konstruktor von Game meldet den ersten Stein, bevor die Ansicht das Spiel kennt.
  if (!game) return;
  if (type === 'spawn') view.onSpawn();
  else if (type === 'rotate') view.onRotate(data);
  else if (type === 'harddrop') view.onHardDrop(data);
  else if (type === 'lock') view.onLock(data);
  else if (type === 'clear') view.onClear(data);
  else if (type === 'collapse') view.onCollapse(data);

  if (autoplay) return;
  sound.play(type, data);
  if (type === 'clear') {
    let title = data.emptied ? 'Schacht leer!' : CLEAR_NAMES[data.layers.length];
    if (data.combo > 1) title += ` × ${data.combo}`;
    hud.popup(title, data.points);
    if (data.levelUp) {
      sound.level = game.level;
      sound.play('levelup');
      hud.toast(`Level ${game.level}`);
    }
  } else if (type === 'gameover') gameOver();
}

function newGame(mode) {
  game = null;
  game = new Game(mode, { onEvent });
  view.setGame(game);
  hud.setGame(game, store.best[mode] ?? 0);
}

function setState(next) {
  state = next;
  document.body.dataset.state = next;
  for (const id of ['menu', 'paused', 'over']) $(id).hidden = id !== next;
  view.orbiting = next === 'menu';
  sound.setPlaying(next === 'playing');
  input.releaseAll();
  layout();
  $(next)?.querySelector('[data-focus]')?.focus({ preventScroll: true });
  if (next === 'playing') document.activeElement?.blur();
}

function start() {
  sound.unlock();
  sound.level = 1;
  autoplay = null;
  newGame(store.mode);
  view.resetCamera();
  setState('playing');
}

function showMenu() {
  newGame('normal');
  autoplay = new Autoplay(game);
  updateBestLabels();
  setState('menu');
}

function gameOver() {
  const best = store.best[game.mode] ?? 0;
  const record = game.score > best;
  if (record) {
    store.best[game.mode] = game.score;
    save();
  }
  $('overTitle').textContent = record ? 'Neuer Rekord' : 'Schacht voll';
  $('overScore').textContent = number(game.score);
  $('overDetail').textContent = `Level ${game.level}, ${game.layers} ${game.layers === 1 ? 'Schicht' : 'Schichten'}, Modus ${MODES[game.mode].label}`;
  setState('over');
}

function act(action, down) {
  if (action === 'soft') {
    if (game && !autoplay) game.softDrop = down && state === 'playing';
    return;
  }
  if (action === 'mute') return toggleMute();
  if (action === 'music') return toggleMusic();
  if (action === 'pause') {
    if (state === 'playing') setState('paused');
    else if (state === 'paused') setState('playing');
    return;
  }
  if (state !== 'playing') return;

  // Steuerung relativ zur Kamera: Achse und Vorzeichen aus der gerundeten Blickrichtung.
  const { right, toward } = view.directions;
  const spin = (v, dir) => game.rotate(v.x ? 0 : 2, dir * (v.x + v.z));
  switch (action) {
    case 'left': game.move(-right.x, -right.z); break;
    case 'right': game.move(right.x, right.z); break;
    case 'far': game.move(-toward.x, -toward.z); break;
    case 'near': game.move(toward.x, toward.z); break;
    case 'tiltAway': spin(right, -1); break;
    case 'tiltToward': spin(right, 1); break;
    case 'rollLeft': spin(toward, 1); break;
    case 'rollRight': spin(toward, -1); break;
    case 'yawLeft': game.rotate(1, -1); break;
    case 'yawRight': game.rotate(1, 1); break;
    case 'drop': game.hardDrop(); break;
    case 'hold': game.hold(); break;
    case 'top': view.toggleTop(); break;
    case 'viewLeft': view.turn(-1); break;
    case 'viewRight': view.turn(1); break;
    case 'viewReset': view.resetCamera(); break;
    case 'layerColors':
      view.layerColors = store.layerColors = !store.layerColors;
      hud.toast(store.layerColors ? 'Farbe nach Schicht' : 'Farbe nach Stein');
      save();
      break;
  }
}

function updateToggles() {
  $('muteButton').setAttribute('aria-pressed', String(!store.muted));
  $('musicButton').setAttribute('aria-pressed', String(store.music));
}

function toggleMute() {
  store.muted = !store.muted;
  sound.setMuted(store.muted);
  updateToggles();
  save();
}

function toggleMusic() {
  store.music = !store.music;
  sound.setMusic(store.music);
  updateToggles();
  save();
}

function updateBestLabels() {
  for (const label of document.querySelectorAll('#modes label')) {
    const best = store.best[label.querySelector('input').value];
    label.querySelector('small').textContent = best ? `Rekord ${number(best)}` : 'Noch kein Rekord';
  }
}

function buildModes() {
  for (const [key, mode] of Object.entries(MODES)) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'mode';
    radio.value = key;
    radio.checked = key === store.mode;
    radio.addEventListener('change', () => { store.mode = key; save(); });
    const title = document.createElement('strong');
    title.textContent = mode.label;
    const info = document.createElement('span');
    info.textContent = mode.info;
    label.append(radio, title, info, document.createElement('small'));
    $('modes').append(label);
  }
}

/** Platz, den Anzeige und Touch Tasten oben und unten belegen, bleibt für den Schacht frei. */
function layout() {
  view.resize();
  const compact = matchMedia('(max-width: 760px)').matches;
  const pads = $('pads').getBoundingClientRect().height;
  const playing = state !== 'menu';
  view.insets = {
    top: playing && compact ? $('hud').getBoundingClientRect().bottom : 24,
    bottom: playing && pads ? pads + 12 : 24,
    left: playing || compact ? 0 : Math.min(innerWidth * 0.45, 560),
  };
}

for (const button of document.querySelectorAll('[data-start]')) button.addEventListener('click', start);
for (const button of document.querySelectorAll('[data-menu]')) button.addEventListener('click', showMenu);
$('resume').addEventListener('click', () => setState('playing'));
$('pauseButton').addEventListener('click', () => act('pause', true));
$('muteButton').addEventListener('click', toggleMute);
$('musicButton').addEventListener('click', toggleMusic);
addEventListener('resize', layout);
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') setState('paused'); });
addEventListener('blur', () => { if (state === 'playing') setState('paused'); });

buildModes();
updateToggles();
showMenu();

let last = performance.now();
let demoRestart = 0;
function frame(now) {
  const ms = Math.min(100, Math.max(0, now - last));
  last = now;
  if (state === 'playing') {
    input.tick(ms);
    game.tick(ms);
  } else if (autoplay) {
    autoplay.tick(ms);
    game.tick(ms);
    if (game.over && (demoRestart += ms) > 2500) {
      demoRestart = 0;
      newGame('normal');
      autoplay = new Autoplay(game);
    }
  }
  hud.update(ms / 1000);
  view.render(ms / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Zugriff für Tests in der Konsole, nur lokal.
if (location.hostname === 'localhost') {
  window.__tetris = { get game() { return game; }, get state() { return state; }, view, act, frame };
}
