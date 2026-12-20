// Everything the launcher remembers on this device lives in one localStorage record.
const KEY = 'console-menu.v1';

const defaults = () => ({
  phone: [], // games added from the App Store search
  retro: [], // emulated games added from Files; the files themselves are in IndexedDB (romdb.js)
  recents: {}, // game id -> last launched (ms)
  favs: [],
  hidden: [],
  settings: {
    psLaunch: 'scheme', // 'scheme' (the app's own link) | 'shortcut' (Shortcut named "PS Remote Play")
    xboxOpen: 'inapp', // 'inapp' | 'safari'
  },
});

function load() {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) return { ...base, ...saved, settings: { ...base.settings, ...saved.settings } };
  } catch {}
  return base;
}

export const state = load();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}

export function markPlayed(id) {
  state.recents[id] = Date.now();
  save();
}

export function toggleIn(list, id) {
  const i = state[list].indexOf(id);
  if (i >= 0) state[list].splice(i, 1);
  else state[list].push(id);
  save();
  return i < 0;
}
