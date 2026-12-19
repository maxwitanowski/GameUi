// Spatial focus: every element with class "f" inside the current scope is a stop.
let current = null;
let onChange = () => {};

export const focused = () => (current && current.isConnected ? current : null);
export const onFocusChange = (fn) => (onChange = fn);

export function setFocus(el, { instant = false } = {}) {
  if (!el) return;
  if (current && current !== el) current.classList.remove('focus');
  current = el;
  el.classList.add('focus');
  reveal(el, instant ? 'auto' : 'smooth');
  onChange(el);
}

// Shelves: the focused row snaps to the top of the screen and the shelf only scrolls
// when the tile would leave it. Everything else just centres.
function reveal(el, behavior) {
  const shelf = el.closest('.shelf');
  const row = el.closest('.row');
  const screen = el.closest('.screen');
  if (!shelf || !row || !screen) {
    el.scrollIntoView({ block: 'center', inline: 'center', behavior });
    return;
  }
  screen.scrollTo({ top: row.offsetTop, behavior });
  const pad = parseFloat(getComputedStyle(shelf).paddingLeft) || 0;
  const left = el.offsetLeft;
  const right = left + el.offsetWidth;
  const peek = 44; // keeps a slice of the next tile in view
  let x = shelf.scrollLeft;
  if (left - pad - peek < x) x = Math.max(0, left - pad - peek);
  else if (right + pad + peek > x + shelf.clientWidth) x = right + pad + peek - shelf.clientWidth;
  if (Math.abs(x - shelf.scrollLeft) > 1) shelf.scrollTo({ left: x, behavior });
}

const stops = (scope) => [...scope.querySelectorAll('.f')].filter((el) => el.offsetParent !== null);

export function focusFirst(scope, opts) {
  setFocus(scope.querySelector('.f[data-autofocus]') || stops(scope)[0], opts);
}

// Gap between two 1-D intervals (0 when they overlap).
const gap = (a1, a2, b1, b2) => Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));

export function moveFocus(dir, scope) {
  const cur = focused();
  if (!cur || !scope.contains(cur)) {
    focusFirst(scope);
    return true;
  }
  const c = cur.getBoundingClientRect();
  const horizontal = dir === 'left' || dir === 'right';
  let best = null;
  let bestAhead = Infinity;
  const candidates = [];

  for (const el of stops(scope)) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    let ahead;
    let side;
    if (dir === 'right') ahead = r.left - c.right;
    else if (dir === 'left') ahead = c.left - r.right;
    else if (dir === 'down') ahead = r.top - c.bottom;
    else ahead = c.top - r.bottom;
    if (ahead < -8) continue;
    if (horizontal) {
      // Sideways moves stay on the same visual row.
      const overlap = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
      if (overlap < Math.min(c.height, r.height) * 0.5) continue;
      side = Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2);
    } else {
      side = gap(c.left, c.right, r.left, r.right) * 4 + Math.abs((r.left + r.right) / 2 - (c.left + c.right) / 2);
    }
    candidates.push({ el, ahead, side });
    bestAhead = Math.min(bestAhead, ahead);
  }

  // Take the nearest row/column first, then the closest item within it.
  for (const cand of candidates) {
    if (cand.ahead > bestAhead + 28) continue;
    if (!best || cand.side < best.side || (cand.side === best.side && cand.ahead < best.ahead)) best = cand;
  }
  if (!best) return false;
  setFocus(best.el);
  return true;
}
