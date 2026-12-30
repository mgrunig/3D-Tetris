// Tastatur, Touch Tasten und Kamera per Zeiger.
// Belegung über event.code, also nach Tastenposition und unabhängig vom Layout.

const KEYS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'far', ArrowDown: 'near',
  KeyW: 'tiltAway', KeyS: 'tiltToward', KeyA: 'rollLeft', KeyD: 'rollRight', KeyQ: 'yawLeft', KeyE: 'yawRight',
  Space: 'drop', ShiftLeft: 'soft', ShiftRight: 'soft', KeyC: 'hold',
  KeyP: 'pause', Escape: 'pause',
  KeyV: 'top', Comma: 'viewLeft', Period: 'viewRight', KeyR: 'viewReset', KeyL: 'layerColors',
  KeyM: 'mute', KeyN: 'music',
};

const REPEATING = new Set(['left', 'right', 'far', 'near']);
const REPEAT_DELAY = 180;
const REPEAT_RATE = 55;

export class Input {
  constructor({ canvas, pads, view, onAction, isPlaying }) {
    this.onAction = onAction;
    this.isPlaying = isPlaying;
    this.held = new Map();

    addEventListener('keydown', (e) => {
      const action = KEYS[e.code];
      if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
      // Im Menü gehören Pfeile und Leertaste den Bedienelementen.
      if (isPlaying()) e.preventDefault();
      if (!e.repeat) this.press(action);
    });
    addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.release(KEYS[e.code]);
    });
    addEventListener('blur', () => this.releaseAll());

    for (const button of pads.querySelectorAll('[data-action]')) {
      const { action } = button.dataset;
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.press(action);
      });
      for (const type of ['pointerup', 'pointercancel']) button.addEventListener(type, () => this.release(action));
      button.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    const pointers = new Map();
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = pointers.get(e.pointerId);
      if (!last || !isPlaying()) return;
      if (pointers.size === 1) view.drag(e.clientX - last[0], e.clientY - last[1]);
      else {
        const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
        const span = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]);
        view.wheel((span(last) - span([e.clientX, e.clientY])) * 4);
      }
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (isPlaying()) view.wheel(e.deltaY);
    }, { passive: false });
  }

  press(action) {
    this.onAction(action, true);
    if (REPEATING.has(action) && this.isPlaying()) this.held.set(action, REPEAT_DELAY);
  }

  release(action) {
    this.held.delete(action);
    if (action === 'soft') this.onAction('soft', false);
  }

  releaseAll() {
    this.held.clear();
    this.onAction('soft', false);
  }

  tick(ms) {
    for (let [action, wait] of this.held) {
      wait -= ms;
      while (wait <= 0) {
        this.onAction(action, true);
        wait += REPEAT_RATE;
      }
      this.held.set(action, wait);
    }
  }
}
