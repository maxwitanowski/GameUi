// Retro: emulated games that run on the phone itself. You add your own game files;
// they are stored on this device and played by an emulator core inside the menu.
import { state, save } from './store.js';
import { putRom, deleteRom } from './romdb.js';

// `core` is the EmulatorJS core, `art` the libretro box-art folder for that system.
export const SYSTEMS = [
  { id: 'nes', short: 'NES', name: 'Nintendo Entertainment System', maker: 'Nintendo', year: 1983, core: 'nes', ext: ['nes', 'fds', 'unf'], art: 'Nintendo - Nintendo Entertainment System' },
  { id: 'snes', short: 'SNES', name: 'Super Nintendo', maker: 'Nintendo', year: 1990, core: 'snes', ext: ['sfc', 'smc'], art: 'Nintendo - Super Nintendo Entertainment System' },
  { id: 'gb', short: 'GB', name: 'Game Boy', maker: 'Nintendo', year: 1989, core: 'gb', ext: ['gb'], art: 'Nintendo - Game Boy' },
  { id: 'gbc', short: 'GBC', name: 'Game Boy Color', maker: 'Nintendo', year: 1998, core: 'gb', ext: ['gbc'], art: 'Nintendo - Game Boy Color' },
  { id: 'gba', short: 'GBA', name: 'Game Boy Advance', maker: 'Nintendo', year: 2001, core: 'gba', ext: ['gba'], art: 'Nintendo - Game Boy Advance' },
  { id: 'n64', short: 'N64', name: 'Nintendo 64', maker: 'Nintendo', year: 1996, core: 'n64', ext: ['n64', 'z64', 'v64'], art: 'Nintendo - Nintendo 64' },
  { id: 'nds', short: 'NDS', name: 'Nintendo DS', maker: 'Nintendo', year: 2004, core: 'nds', ext: ['nds'], art: 'Nintendo - Nintendo DS' },
  { id: 'md', short: 'MD', name: 'Mega Drive / Genesis', maker: 'Sega', year: 1988, core: 'segaMD', ext: ['md', 'gen', 'smd'], art: 'Sega - Mega Drive - Genesis' },
  { id: 'sms', short: 'SMS', name: 'Master System', maker: 'Sega', year: 1985, core: 'segaMS', ext: ['sms'], art: 'Sega - Master System - Mark III' },
  { id: 'gg', short: 'GG', name: 'Game Gear', maker: 'Sega', year: 1990, core: 'segaGG', ext: ['gg'], art: 'Sega - Game Gear' },
  { id: 'psx', short: 'PS1', name: 'PlayStation', maker: 'Sony', year: 1994, core: 'psx', ext: ['chd', 'pbp'], art: 'Sony - PlayStation' },
  { id: 'pce', short: 'PCE', name: 'PC Engine / TurboGrafx-16', maker: 'NEC', year: 1987, core: 'pce', ext: ['pce'], art: 'NEC - PC Engine - TurboGrafx 16' },
  { id: 'a2600', short: '2600', name: 'Atari 2600', maker: 'Atari', year: 1977, core: 'atari2600', ext: ['a26'], art: 'Atari - 2600' },
  { id: 'lynx', short: 'LYNX', name: 'Atari Lynx', maker: 'Atari', year: 1989, core: 'lynx', ext: ['lnx'], art: 'Atari - Lynx' },
  { id: 'ngp', short: 'NGP', name: 'Neo Geo Pocket', maker: 'SNK', year: 1998, core: 'ngp', ext: ['ngp', 'ngc'], art: 'SNK - Neo Geo Pocket Color' },
  { id: 'ws', short: 'WS', name: 'WonderSwan', maker: 'Bandai', year: 1999, core: 'ws', ext: ['ws', 'wsc'], art: 'Bandai - WonderSwan Color' },
  { id: 'arcade', short: 'ARC', name: 'Arcade', maker: 'Coin-op', year: 1978, core: 'arcade', ext: [], art: 'FBNeo - Arcade Games' },
];

export const system = (id) => SYSTEMS.find((s) => s.id === id);

const extOf = (file) => (file.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const baseOf = (file) => file.replace(/\.[^.]+$/, '');

// "Legend of Zelda, The - A Link to the Past (USA) [!].sfc" -> "The Legend of Zelda - A Link to the Past"
function titleOf(file) {
  const name = baseOf(file).replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/_/g, ' ').trim() || baseOf(file);
  return name.replace(/^(.*?), (The|A|An)\b/, '$2 $1');
}

// The stored record is small; the rest is worked out each time the library is listed.
export function retroGames() {
  return state.retro.filter((r) => system(r.system)).map((r) => {
    const sys = system(r.system);
    const art = encodeURIComponent(baseOf(r.file).replace(/[&*/:`<>?\\|"]/g, '_'));
    return {
      ...r,
      source: 'retro',
      shape: 'square',
      title: titleOf(r.file),
      platform: sys.name,
      art: `https://raw.githubusercontent.com/libretro-thumbnails/${sys.art.replace(/ /g, '_')}/master/Named_Boxarts/${art}.png`,
    };
  });
}

// Inside a system every file belongs to it; from the overview the file extension decides.
export async function addFiles(files, sysId) {
  let added = 0;
  const skipped = [];
  navigator.storage?.persist?.().catch(() => {});
  for (const file of files) {
    const sys = sysId ? system(sysId) : SYSTEMS.find((s) => s.ext.includes(extOf(file.name)));
    if (!sys) {
      skipped.push(file.name);
      continue;
    }
    const id = `retro:${sys.id}:${file.name}`;
    try {
      await putRom(id, file);
    } catch {
      skipped.push(file.name);
      continue;
    }
    state.retro = state.retro.filter((r) => r.id !== id);
    state.retro.push({ id, system: sys.id, file: file.name, size: file.size, added: Date.now() });
    added++;
  }
  save();
  return { added, skipped };
}

export function removeGame(id) {
  state.retro = state.retro.filter((r) => r.id !== id);
  save();
  return deleteRom(id).catch(() => {});
}

// iOS only opens the file picker from a real tap, so a controller press may do nothing.
let picker;
export function pickFiles(onPicked) {
  picker?.remove();
  picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.hidden = true;
  picker.addEventListener('change', () => {
    if (picker.files.length) onPicked([...picker.files]);
  });
  document.body.append(picker);
  picker.click();
}

/* ---------- playing ---------- */

let frame = null;
let onExit = null;

export const playing = () => !!frame;

const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []);

export function play(game, exited) {
  stop(true);
  onExit = exited;
  frame = document.createElement('iframe');
  frame.id = 'emu';
  frame.allow = 'autoplay; fullscreen; gamepad';
  const q = new URLSearchParams({ id: game.id, core: system(game.system).core, file: game.file });
  if (pads().length) q.set('pad', '1');
  frame.src = `play.html?${q}`;
  document.body.append(frame);
  frame.focus();

  // Leave the game with the controller: Home, or hold Select + Start like on a handheld.
  let since = 0;
  const mine = frame;
  const watch = (now) => {
    if (frame !== mine) return;
    const list = pads();
    const combo = list.some((p) => p.buttons[8]?.pressed && p.buttons[9]?.pressed);
    since = combo ? since || now : 0;
    if (list.some((p) => p.buttons[16]?.pressed) || (combo && now - since > 700)) return stop();
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

export function stop(silent = false) {
  const old = frame;
  if (!old) return;
  frame = null;
  try {
    // Write the in-game save to storage before the emulator goes away.
    old.contentWindow.EJS_emulator?.gameManager?.saveSaveFiles();
  } catch {}
  setTimeout(() => old.remove(), 120);
  if (silent) return;
  // Hand the controller back to the menu only once the buttons that quit are released.
  const done = onExit;
  const settle = () => {
    if (pads().some((p) => p.buttons.some((b) => b.pressed))) return requestAnimationFrame(settle);
    done?.();
  };
  setTimeout(settle, 140);
}

window.addEventListener('message', (e) => {
  if (e.origin === location.origin && e.data?.type === 'retro:exit' && e.source === frame?.contentWindow) stop();
});
