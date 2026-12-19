// Controller + keyboard -> named actions: up/down/left/right, a, b, x, y, lb, rb, lt, rt, menu.
const BUTTONS = {
  0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt',
  8: 'menu', 9: 'menu', 12: 'up', 13: 'down', 14: 'left', 15: 'right',
};
const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'a', Escape: 'b', PageUp: 'lt', PageDown: 'rt', '[': 'lb', ']': 'rb',
};
// Only used while no text field wants the letters.
const LETTER_KEYS = { x: 'x', y: 'y', '/': 'y', q: 'lb', e: 'rb', m: 'menu', Backspace: 'b' };
const REPEATING = new Set(['up', 'down', 'left', 'right', 'lt', 'rt']);
const REPEAT_DELAY = 380;
const REPEAT_RATE = 105;
const STICK = 0.55;

export function initInput({ emit, typing, onPad }) {
  const held = new Map(); // action -> time of next repeat
  let armed = false; // stay deaf until every button is released (after launch/return)
  let hadPad = null;

  function poll(now) {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if ((pads.length > 0) !== hadPad) {
      hadPad = pads.length > 0;
      onPad(hadPad, pads[0]?.id || '');
    }

    const down = new Set();
    for (const pad of pads) {
      pad.buttons.forEach((b, i) => {
        if (BUTTONS[i] && (b.pressed || b.value > 0.5)) down.add(BUTTONS[i]);
      });
      const [x = 0, y = 0] = pad.axes;
      if (Math.abs(x) > Math.abs(y)) {
        if (x > STICK) down.add('right');
        else if (x < -STICK) down.add('left');
      } else if (y > STICK) down.add('down');
      else if (y < -STICK) down.add('up');
    }

    if (!armed) {
      if (down.size === 0) armed = true;
    } else {
      for (const action of down) {
        const next = held.get(action);
        if (next === undefined) {
          held.set(action, now + REPEAT_DELAY);
          emit(action);
        } else if (REPEATING.has(action) && now >= next) {
          held.set(action, now + REPEAT_RATE);
          emit(action);
        }
      }
      for (const action of [...held.keys()]) if (!down.has(action)) held.delete(action);
    }
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);

  document.addEventListener('visibilitychange', () => {
    armed = false;
    held.clear();
  });

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    let action = KEYS[e.key];
    if (!action && !typing()) action = LETTER_KEYS[e.key];
    if (!action) return;
    e.preventDefault();
    emit(action);
  });
}
