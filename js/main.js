import { state, save, markPlayed, toggleIn } from './store.js';
import { initInput } from './input.js';
import { focused, setFocus, focusFirst, moveFocus, onFocusChange } from './focus.js';
import { launchUrl, launchNote, openLink, phoneMethod, knownScheme, native } from './launch.js';
import * as retro from './retro.js';

const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'phone', label: 'On iPhone' },
  { id: 'ps', label: 'PlayStation' },
  { id: 'xbox', label: 'Game Pass' },
  { id: 'retro', label: 'Retro' },
];
const SOURCE = {
  phone: { name: 'On this iPhone', host: 'Installed on iPhone' },
  ps: { name: 'PlayStation', host: 'Streams from your PlayStation' },
  xbox: { name: 'Game Pass', host: 'Xbox Cloud Gaming' },
  retro: { name: 'Retro', host: 'Runs on this iPhone' },
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const lib = { phone: [], ps: [], xbox: [], retro: [] };
const byId = new Map();
const synced = { ps: null, xbox: null };
let tab = 'home';
let retroSys = null; // the system open on the Retro tab, or null for the list of systems
const lastFocus = {}; // tab -> focus key
const overlays = []; // { kind, el, returnKey, onClose }

/* ---------- library ---------- */

function index() {
  lib.phone = state.phone.map((g) => ({ ...g, source: 'phone' }));
  lib.retro = retro.retroGames();
  byId.clear();
  for (const list of Object.values(lib)) for (const g of list) byId.set(g.id, g);
}

async function loadData() {
  const get = (url) =>
    fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [ps, xbox] = await Promise.all([get('data/psn.json'), get('data/xbox.json')]);
  lib.ps = (ps?.games || []).map((g) => ({ ...g, source: 'ps' }));
  lib.xbox = (xbox?.games || []).map((g) => ({ ...g, source: 'xbox' }));
  synced.ps = ps?.syncedAt || null;
  synced.xbox = xbox?.syncedAt || null;
  index();
}

const shown = (list) => list.filter((g) => !state.hidden.includes(g.id));

// Launches from here, merged with what PSN says was played on the console itself.
function lastPlayed(g) {
  return Math.max(state.recents[g.id] || 0, g.lastPlayed ? Date.parse(g.lastPlayed) || 0 : 0);
}

function recentGames() {
  return shown([...byId.values()])
    .filter((g) => lastPlayed(g) > 0)
    .sort((a, b) => lastPlayed(b) - lastPlayed(a))
    .slice(0, 14);
}

function ago(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return days === 1 ? 'Yesterday' : `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

// A different handful of Game Pass titles each day.
function dailyPicks(list, count) {
  const d = new Date();
  let seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pool = [...list];
  const picks = [];
  while (pool.length && picks.length < count) picks.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return picks;
}

/* ---------- rendering ---------- */

function sized(url, w, h) {
  if (!url || url.includes('?')) return url;
  if (url.includes('store-images.s-microsoft.com')) return `${url}?w=${w}&h=${h}&q=80`;
  if (url.includes('image.api.playstation.com')) return `${url}?w=${w}`;
  return url;
}

// A stable hue per title, for the colour card shown when a game has no artwork.
function hue(title) {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.codePointAt(0)) % 360;
  return 190 + (h % 110); // teal through violet
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });

function tileHTML(g, { wide = false, sub = '' } = {}) {
  wide = wide && !!g.hero;
  const shape = wide ? 'hero' : g.shape || 'square';
  const src =
    shape === 'hero' ? sized(g.hero, 880, 495) : sized(g.art, 360, shape === 'poster' ? 540 : 360);
  return `<button class="tile f is-${shape} src-${g.source}${wide ? ' wide' : ''}" data-id="${esc(g.id)}">
    <span class="art" style="--h:${hue(g.title)}">${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="">` : ''}<span class="fallback">${esc(g.title)}</span></span>
    <span class="dot ${g.source}"></span>${state.favs.includes(g.id) ? '<span class="fav">★</span>' : ''}
    <span class="cap"><b>${esc(g.title)}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</span>
  </button>`;
}

const actionTile = (action, glyph, label, extra = '') =>
  `<button class="tile f action" data-action="${action}" data-label="${esc(label)}"${extra}>
    <span class="art"><span class="glyph">${glyph}</span><b>${esc(label)}</b></span>
  </button>`;

const shelf = (title, note, tiles, cls = '') =>
  `<section class="row ${cls}">
    <h2>${esc(title)}${note ? `<small>${esc(note)}</small>` : ''}</h2>
    <div class="shelf">${tiles}</div>
  </section>`;

function renderHome() {
  const recents = recentGames();
  const favs = shown(state.favs.map((id) => byId.get(id)).filter(Boolean));
  const phone = shown(lib.phone);
  const ps = shown(lib.ps);
  const xbox = shown(lib.xbox);
  let html = '';

  html += recents.length
    ? shelf('Recently played', '', recents.map((g, i) => tileHTML(g, { wide: i === 0, sub: ago(lastPlayed(g)) })).join(''), 'mixed')
    : `<section class="row"><h2>Recently played</h2>
        <p class="empty">Nothing yet. Whatever you launch from here shows up in this row.</p></section>`;

  if (favs.length) html += shelf('Favourites', '', favs.map((g) => tileHTML(g)).join(''), 'mixed');

  html += shelf(
    SOURCE.phone.name,
    phone.length ? `${phone.length} installed` : 'Add the games you have installed',
    phone.slice(0, 16).map((g) => tileHTML(g)).join('') + actionTile('add-phone', '+', 'Add a game')
  );

  html += shelf(
    SOURCE.ps.name,
    ps.length ? `Remote Play · ${ps.length} games` : 'Remote Play',
    ps.slice(0, 14).map((g) => tileHTML(g)).join('') +
      (ps.length > 14 ? actionTile('tab', '›', `All ${ps.length}`, ' data-tab="ps"') : '') +
      (ps.length ? '' : actionTile('open-remote-play', '▶', 'Open Remote Play') + actionTile('tab', '?', 'Set up library', ' data-tab="ps"'))
  );

  html += shelf(
    SOURCE.xbox.name,
    xbox.length ? `Cloud · today's picks from ${xbox.length}` : 'Cloud',
    dailyPicks(xbox, 14).map((g) => tileHTML(g)).join('') +
      (xbox.length ? actionTile('tab', '›', `All ${xbox.length}`, ' data-tab="xbox"') : '')
  );

  const old = shown(lib.retro).sort((a, b) => b.added - a.added);
  html += shelf(
    SOURCE.retro.name,
    old.length ? `Emulated · ${old.length} on this iPhone` : 'Emulated on this iPhone',
    old.slice(0, 14).map((g) => tileHTML(g)).join('') +
      actionTile('tab', '›', old.length ? 'All systems' : 'Set up', ' data-tab="retro"')
  );

  $('[data-screen="home"]').innerHTML = html;
}

function pageHead(title, note) {
  return `<header class="page-head"><h1>${esc(title)}</h1><p>${note}</p></header>`;
}

function renderPhone() {
  const games = shown(lib.phone).sort(byTitle);
  $('[data-screen="phone"]').innerHTML =
    pageHead(SOURCE.phone.name, games.length
      ? `${games.length} game${games.length === 1 ? '' : 's'} · opens the app on this phone`
      : 'iOS does not let a web page see what is installed, so add your games once with the + tile. Art comes from the App Store.') +
    `<div class="grid">${actionTile('add-phone', '+', 'Add a game')}${games.map((g) => tileHTML(g)).join('')}</div>`;
}

function renderPs() {
  const games = shown(lib.ps).sort(byTitle);
  const note = games.length
    ? `${games.length} games from your PSN library · opens PS Remote Play, then pick the game on your console`
    : 'No library synced yet. On your PC, add your PSN token to <code>.env</code> and run <code>npm run sync:psn</code> (steps are at the top of <code>scripts/sync-psn.mjs</code>). Remote Play itself works right now.';
  $('[data-screen="ps"]').innerHTML =
    pageHead(SOURCE.ps.name, note) +
    `<div class="grid">${actionTile('open-remote-play', '▶', 'Open Remote Play')}${games
      .map((g) => tileHTML(g, { sub: g.platform || '' }))
      .join('')}</div>`;
}

function renderXbox() {
  const games = shown(lib.xbox);
  $('[data-screen="xbox"]').innerHTML =
    pageHead(SOURCE.xbox.name, games.length
      ? `${games.length} cloud games on Ultimate · streams through Xbox Cloud Gaming`
      : 'Catalogue missing. Run <code>npm run sync:xbox</code> on your PC.') +
    `<div class="grid">${games.map((g) => tileHTML(g)).join('')}</div>`;
}

function renderSystems() {
  const count = (s) => lib.retro.filter((g) => g.system === s.id).length;
  // Systems that have games come first, like a handheld that only lists what is on the card.
  const systems = [...retro.SYSTEMS].sort((a, b) => !count(a) - !count(b));
  const card = (s, n) =>
    `<button class="tile f is-square sys${n ? '' : ' none'}" data-action="retro-sys" data-sys="${s.id}" data-label="${esc(s.name)}">
      <span class="art" style="--h:${hue(s.name)}"><span class="plate"><b>${esc(s.short)}</b><i>${esc(s.maker)} · ${s.year}</i></span></span>
      <span class="cap"><b>${esc(s.name)}</b><i>${n ? `${n} game${n === 1 ? '' : 's'}` : 'Empty'}</i></span>
    </button>`;
  return pageHead(SOURCE.retro.name, lib.retro.length
      ? `${lib.retro.length} game${lib.retro.length === 1 ? '' : 's'} · emulated on this iPhone, no streaming`
      : 'Emulated on this iPhone. Add game files you own from the Files app; they stay on this phone.') +
    `<div class="grid">${actionTile('add-rom', '+', 'Add games')}${systems.map((s) => card(s, count(s))).join('')}</div>`;
}

function renderRetro() {
  const sys = retro.system(retroSys);
  if (!sys) {
    retroSys = null;
    $('[data-screen="retro"]').innerHTML = renderSystems();
    return;
  }
  const games = shown(lib.retro).filter((g) => g.system === sys.id).sort(byTitle);
  $('[data-screen="retro"]').innerHTML =
    pageHead(sys.name, games.length
      ? `${games.length} game${games.length === 1 ? '' : 's'} · ${esc(sys.maker)} ${sys.year}`
      : `No games yet. Any file you add here is treated as a ${esc(sys.name)} game.`) +
    `<div class="grid">${actionTile('retro-back', '‹', 'All systems')}${actionTile('add-rom', '+', 'Add games')}${games
      .map((g) => tileHTML(g))
      .join('')}</div>`;
}

function openSystem(id) {
  const from = retroSys;
  retroSys = id;
  renderRetro();
  screenEl('retro').scrollTop = 0;
  const el = id ? null : findByKey(screenEl('retro'), { action: 'retro-sys', sys: from });
  if (el) setFocus(el, { instant: true });
  else focusFirst(screenEl('retro'), { instant: true });
}

function addRoms() {
  // iOS opens Files only from a finger tap, never from a controller button.
  if (document.body.classList.contains('pad')) toast('If Files does not open, tap "Add games" with your finger.', 4500);
  retro.pickFiles(async (files) => {
    toast(`Adding ${files.length} file${files.length === 1 ? '' : 's'}…`, 60000);
    const { added, skipped } = await retro.addFiles(files, retroSys);
    index();
    renderScreens();
    toast(skipped.length
      ? `${added} added, ${skipped.length} not recognised. Open the system first, then add those files there.`
      : `${added} game${added === 1 ? '' : 's'} added`, skipped.length ? 6000 : 2600);
  });
}

// The tab bar shows four sections at a time; the rest scroll in from the side.
function renderTabs() {
  $('#tabs').innerHTML =
    `<kbd>LB</kbd><div class="seg">` +
    TABS.map((t) => `<button class="tab" data-tab="${t.id}">${t.label}</button>`).join('') +
    `</div><kbd>RB</kbd>`;
  const seg = $('.seg');
  const edges = () => {
    seg.classList.toggle('more-left', seg.scrollLeft > 2);
    seg.classList.toggle('more-right', seg.scrollLeft + seg.clientWidth < seg.scrollWidth - 2);
  };
  seg.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', edges);
  markTab(true);
  edges();
}

function markTab(instant = false) {
  const seg = $('.seg');
  for (const el of seg.children) el.classList.toggle('on', el.dataset.tab === tab);
  const on = $('.tab.on', seg);
  if (!on) return;
  const inset = seg.children[0].offsetLeft;
  let x = seg.scrollLeft;
  if (on.offsetLeft - inset < x) x = on.offsetLeft - inset;
  else if (on.offsetLeft + on.offsetWidth + inset > x + seg.clientWidth) x = on.offsetLeft + on.offsetWidth + inset - seg.clientWidth;
  if (x !== seg.scrollLeft) seg.scrollTo({ left: x, behavior: instant ? 'auto' : 'smooth' });
}

const hint = (glyph, label) => `<span><kbd>${glyph}</kbd>${label}</span>`;

function renderHints() {
  const top = overlays.at(-1);
  const el = focused();
  let html;
  if (top?.kind === 'search') {
    html = hint('A', 'Select') + hint('X', 'Delete') + hint('Y', 'Space') + hint('B', 'Back');
  } else if (top) {
    html = hint('A', 'Select') + hint('B', 'Back');
  } else {
    const game = el?.dataset.id;
    html =
      hint('A', game ? 'Play' : 'Select') +
      (game ? hint('X', 'Details') : '') +
      (tab !== 'home' && screenEl().querySelectorAll('.tile[data-id]').length > 24 ? hint('LT RT', 'Jump A-Z') : '') +
      hint('Y', 'Search') +
      hint('☰', 'Settings') +
      (tab !== 'home' ? hint('B', tab === 'retro' && retroSys ? 'Systems' : 'Home') : '');
  }
  $('#hints').innerHTML = html;
}

const screenEl = (id = tab) => $(`[data-screen="${id}"]`);
const scope = () => overlays.at(-1)?.el || screenEl();

const focusKey = (el) =>
  !el ? null : el.dataset.id ? { id: el.dataset.id }
    : el.dataset.action ? { action: el.dataset.action, tab: el.dataset.tab, sys: el.dataset.sys } : null;

function findByKey(root, key) {
  if (!key) return null;
  if (key.id) return root.querySelector(`.f[data-id="${CSS.escape(key.id)}"]`);
  return [...root.querySelectorAll(`.f[data-action="${key.action}"]`)].find((el) => el.dataset.tab === key.tab && el.dataset.sys === key.sys) || null;
}

function renderScreens() {
  const key = overlays.length ? null : focusKey(focused());
  renderHome();
  renderPhone();
  renderPs();
  renderXbox();
  renderRetro();
  if (!overlays.length) {
    const el = findByKey(screenEl(), key);
    if (el) setFocus(el, { instant: true });
    else focusFirst(screenEl(), { instant: true });
  }
}

// Restarts a one-shot CSS animation class on an element.
function react(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

function show(next, key) {
  if (!overlays.length) lastFocus[tab] = focusKey(focused());
  const step = TABS.findIndex((t) => t.id === next) - TABS.findIndex((t) => t.id === tab);
  tab = next;
  document.body.dataset.tab = tab;
  for (const s of document.querySelectorAll('.screen')) {
    s.classList.toggle('active', s.dataset.screen === tab);
    s.classList.remove('enter-left', 'enter-right');
  }
  if (step) react(screenEl(), step > 0 ? 'enter-right' : 'enter-left');
  markTab();
  const el = findByKey(screenEl(), key || lastFocus[tab]);
  if (el) setFocus(el, { instant: true });
  else {
    screenEl().scrollTop = 0;
    focusFirst(screenEl(), { instant: true });
  }
}

/* ---------- backdrop, toast, clock ---------- */

let backdropUrl = '';
let backdropTimer;
function setBackdrop(g) {
  const sharp = !!g?.hero;
  let url = g ? (sharp ? sized(g.hero, 1280, 720) : sized(g.art, 480, 270)) : '';
  // No artwork at all: a wash in the same colour as the game's card.
  const wash = g && !url ? `radial-gradient(90% 120% at 78% 20%, hsl(${hue(g.title)} 42% 26%), transparent 70%)` : '';
  if (wash) url = wash;
  if (url === backdropUrl) return;
  backdropUrl = url;
  clearTimeout(backdropTimer);
  // Wait a beat so flicking along a row does not load every game's art.
  backdropTimer = setTimeout(() => {
    const swap = () => {
      if (backdropUrl !== url) return;
      const [a, b] = document.querySelectorAll('#backdrop .layer');
      const next = a.classList.contains('on') ? b : a;
      const prev = next === a ? b : a;
      next.style.backgroundImage = wash || (url ? `url("${url.replace(/"/g, '%22')}")` : '');
      next.classList.toggle('soft', !sharp && !wash);
      next.classList.toggle('on', !!url);
      prev.classList.remove('on');
    };
    if (!url || wash) return swap();
    const img = new Image();
    img.onload = img.onerror = swap;
    img.src = url;
  }, 130);
}

// The big title block on Home that names whatever is focused.
function renderSpot(el) {
  const spot = $('#spot');
  const g = byId.get(el?.dataset.id);
  const key = g ? g.id : `${el?.dataset.action}:${el?.dataset.tab}`;
  if (spot.dataset.key === key) return;
  spot.dataset.key = key;
  if (g) {
    const played = lastPlayed(g);
    const facts = [SOURCE[g.source].host, g.platform, g.genre, played ? `Played ${ago(played).toLowerCase()}` : null]
      .filter(Boolean).map(esc).join(' · ');
    spot.innerHTML = `<h1>${esc(g.title)}</h1>
      <p class="facts"><span class="dot ${g.source}"></span>${facts}</p>
      ${g.desc ? `<p>${esc(g.desc)}</p>` : ''}`;
  } else {
    spot.innerHTML = `<h1>${esc(el?.dataset.label || '')}</h1>`;
  }
  react(spot, 'swap');
}

let toastTimer;
function toast(text, ms = 2600) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

function tick() {
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/* ---------- launching ---------- */

// The menu clears and the game's art fills the screen for a moment before handing over.
async function launch(g) {
  if (document.body.classList.contains('launching')) return;
  markPlayed(g.id);
  setBackdrop(g);
  $('#launch').innerHTML = `<small>${esc(launchNote(g))}</small><b>${esc(g.title)}</b><i></i>`;
  document.body.classList.add('launching');
  await new Promise((r) => setTimeout(r, 500));
  if (g.source === 'retro') return playRetro(g);
  const opened = await openLink(launchUrl(g));
  if (opened) return; // cleared when the menu comes back on screen
  document.body.classList.remove('launching');
  if (g.source === 'ps') {
    toast(state.settings.psLaunch === 'scheme'
      ? 'PS Remote Play did not open. In Settings (☰) switch PlayStation to "Shortcut".'
      : 'Shortcut "PS Remote Play" not found. Create it in Shortcuts: Open App → PS Remote Play.', 6000);
  } else if (g.source === 'phone') {
    toast(`Could not open ${g.title}. Press X on it to change how it launches.`, 6000);
  }
}

// Retro games play in a frame over the menu; "away" keeps the controller off the menu underneath.
function playRetro(g) {
  document.body.classList.add('away');
  retro.play(g, () => {
    document.body.classList.remove('launching', 'away');
    if (!overlays.length) renderScreens();
  });
}

function openRemotePlay() {
  toast('Opening PS Remote Play');
  openLink(launchUrl({ source: 'ps' })).then((opened) => {
    if (!opened) toast('PS Remote Play did not open. In Settings (☰) switch PlayStation to "Shortcut".', 6000);
  });
}

/* ---------- overlays ---------- */

function openOverlay(kind, html, onClose) {
  const el = document.createElement('div');
  el.className = `overlay ${kind}`;
  el.innerHTML = html;
  const o = { kind, el, returnKey: focusKey(focused()), onClose };
  $('#overlays').append(el);
  overlays.push(o);
  document.body.classList.add('has-overlay');
  focusFirst(el, { instant: true });
  renderHints();
  return o;
}

function closeOverlay() {
  const o = overlays.pop();
  if (!o) return;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  o.el.remove();
  document.body.classList.toggle('has-overlay', overlays.length > 0);
  o.onClose?.();
  const el = findByKey(scope(), o.returnKey);
  if (el) setFocus(el, { instant: true });
  else focusFirst(scope(), { instant: true });
  renderHints();
}

// Game details: play, favourite, hide, and (for phone games) how the app is opened.
const METHODS = [
  { mode: 'auto', label: 'Auto' },
  { mode: 'shortcut', label: 'Shortcut' },
  { mode: 'scheme', label: 'App link' },
  { mode: 'store', label: 'App Store' },
];

function methodNote(g) {
  const mode = g.launch?.mode || 'auto';
  const title = esc(g.title);
  if (mode === 'shortcut')
    return `One press, any game. In the Shortcuts app make a shortcut with the single action <b>Open App → ${title}</b> and name it exactly <b>${title}</b>.`;
  if (mode === 'scheme')
    return g.launch?.scheme
      ? `Opens <b>${esc(g.launch.scheme)}</b>. Select App link again to change it.`
      : 'Type the game\'s own link, for example <b>minecraft://</b>.';
  if (mode === 'store') return 'Opens the game\'s App Store page, where you tap <b>Open</b>.';
  return knownScheme(g)
    ? `Uses this game's built-in link <b>${esc(knownScheme(g))}</b>.`
    : 'No built-in link is known for this game, so Auto opens its App Store page where you tap <b>Open</b>. Pick <b>Shortcut</b> for a one-press launch.';
}

function detailsHTML(g) {
  const isFav = state.favs.includes(g.id);
  const played = lastPlayed(g);
  const facts = [SOURCE[g.source].host, g.platform, g.genre, g.dev, played ? `Played ${ago(played).toLowerCase()}` : null]
    .filter(Boolean).map(esc).join(' · ');
  const art = sized(g.art, 480, g.shape === 'poster' ? 720 : 480);
  const mode = g.launch?.mode || 'auto';
  return `<div class="sheet">
    <div class="cover is-${g.shape || 'square'} src-${g.source}">${art ? `<img src="${esc(art)}" alt="">` : ''}</div>
    <div class="info">
      <h1>${esc(g.title)}</h1>
      <p class="facts"><span class="dot ${g.source}"></span>${facts}</p>
      ${g.desc ? `<p class="desc">${esc(g.desc)}</p>` : ''}
      <div class="btns">
        <button class="btn primary f" data-act="play" data-autofocus>▶ Play</button>
        <button class="btn f" data-act="fav">${isFav ? '★ Favourited' : '☆ Favourite'}</button>
        <button class="btn f" data-act="${g.source === 'xbox' || g.source === 'ps' ? 'hide' : 'remove'}">${g.source === 'xbox' || g.source === 'ps' ? 'Hide' : 'Remove'}</button>
      </div>
      ${g.source === 'phone' ? `<div class="method">
        <h3>Opens with</h3>
        <div class="btns">${METHODS.map((m) =>
          `<button class="btn small f${m.mode === mode ? ' on' : ''}" data-act="method" data-mode="${m.mode}">${m.label}</button>`).join('')}</div>
        <p class="note">${methodNote(g)}</p>
      </div>` : ''}
    </div>
  </div>`;
}

function openDetails(g) {
  const o = openOverlay('details', detailsHTML(g), renderScreens);
  o.game = g;
}

function refreshDetails(o, act, mode) {
  o.el.innerHTML = detailsHTML(o.game);
  const sel = mode ? `[data-act="${act}"][data-mode="${mode}"]` : `[data-act="${act}"]`;
  setFocus(o.el.querySelector(sel) || o.el.querySelector('.f'), { instant: true });
}

function detailsAct(o, el) {
  const g = o.game;
  const act = el.dataset.act;
  if (act === 'play') {
    closeOverlay();
    launch(g);
  } else if (act === 'fav') {
    toggleIn('favs', g.id);
    refreshDetails(o, 'fav');
  } else if (act === 'hide') {
    toggleIn('hidden', g.id);
    closeOverlay();
    toast(`${g.title} hidden. Bring it back from Settings.`);
  } else if (act === 'remove') {
    if (g.source === 'retro') retro.removeGame(g.id);
    state.phone = state.phone.filter((p) => p.id !== g.id);
    delete state.recents[g.id];
    state.favs = state.favs.filter((id) => id !== g.id);
    save();
    index();
    closeOverlay();
  } else if (act === 'method') {
    const mode = el.dataset.mode;
    const stored = state.phone.find((p) => p.id === g.id);
    if (mode === 'scheme') {
      const link = prompt(`App link for ${g.title} (for example minecraft://)`, stored.launch?.scheme || knownScheme(g) || '');
      if (!link || !/^[a-z][a-z0-9+.-]*:/i.test(link.trim())) return;
      stored.launch = { mode, scheme: link.trim() };
    } else {
      stored.launch = { ...stored.launch, mode };
    }
    save();
    index();
    o.game = byId.get(g.id);
    refreshDetails(o, 'method', mode);
  }
}

// Search: one on-screen keyboard, used for the library and for adding App Store games.
const KEY_ROWS = ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm:-.'];

function openSearch(mode) {
  const keys = KEY_ROWS.map((row) => [...row].map((k) => `<button class="key f" data-key="${esc(k)}">${esc(k)}</button>`).join('')).join('');
  const o = openOverlay('search', `
    <div class="pane keys">
      <input class="query" type="search" autocomplete="off" autocapitalize="off" spellcheck="false"
        placeholder="${mode === 'appstore' ? 'Search the App Store' : 'Search your games'}">
      <div class="osk">${keys}
        <button class="key f wide6" data-key=" " data-autofocus>space</button>
        <button class="key f wide2" data-key="back">⌫</button>
        <button class="key f wide2" data-key="clear">clear</button>
      </div>
    </div>
    <div class="pane results"><div class="grid"></div></div>`, mode === 'appstore' ? renderScreens : undefined);
  o.mode = mode;
  o.input = $('.query', o.el);
  o.input.addEventListener('input', () => runSearch(o));
  runSearch(o);
}

function typeKey(o, key) {
  const v = o.input.value;
  o.input.value = key === 'back' ? v.slice(0, -1) : key === 'clear' ? '' : v + key;
  runSearch(o);
}

function runSearch(o) {
  const q = o.input.value.trim().toLowerCase();
  const grid = $('.results .grid', o.el);
  if (o.mode === 'library') {
    const all = shown([...lib.phone, ...lib.ps, ...lib.xbox, ...lib.retro]);
    const hits = q ? all.filter((g) => g.title.toLowerCase().includes(q)) : recentGames();
    hits.sort((a, b) => (q ? a.title.toLowerCase().indexOf(q) - b.title.toLowerCase().indexOf(q) : 0));
    grid.innerHTML = hits.length
      ? hits.slice(0, 60).map((g) => tileHTML(g)).join('')
      : `<p class="empty">${q ? 'No games match.' : 'Type to search every section at once.'}</p>`;
    return;
  }
  clearTimeout(o.timer);
  if (q.length < 2) {
    grid.innerHTML = '<p class="empty">Type the name of a game you have installed.</p>';
    return;
  }
  o.timer = setTimeout(async () => {
    const country = (navigator.language.split('-')[1] || 'au').toLowerCase();
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=software&country=${country}&limit=24`);
      const data = await res.json();
      if (o.input.value.trim().toLowerCase() !== q || !o.el.isConnected) return;
      o.found = data.results.map((r) => ({
        id: `phone:${r.trackId}`,
        trackId: r.trackId,
        bundleId: r.bundleId,
        title: r.trackName.split(/\s[-–—:|]\s/)[0].trim() || r.trackName,
        art: r.artworkUrl512 || r.artworkUrl100,
        shape: 'square',
        genre: r.primaryGenreName,
        dev: r.artistName,
        launch: { mode: 'auto' },
        source: 'phone',
      }));
      grid.innerHTML = o.found.length
        ? o.found.map((g) => tileHTML(g, { sub: byId.has(g.id) ? 'Added' : g.dev })).join('')
        : '<p class="empty">Nothing on the App Store matches.</p>';
    } catch {
      grid.innerHTML = '<p class="empty">Could not reach the App Store. Check your connection.</p>';
    }
  }, 350);
}

function searchAct(o, el) {
  if (el.dataset.key) return typeKey(o, el.dataset.key);
  const id = el.dataset.id;
  if (!id) return;
  if (o.mode === 'library') {
    const g = byId.get(id);
    closeOverlay();
    launch(g);
    return;
  }
  const g = o.found?.find((f) => f.id === id);
  if (!g) return;
  if (!byId.has(id)) {
    const { source, ...stored } = g;
    state.phone.push(stored);
    save();
    index();
  }
  closeOverlay();
  show('phone', { id });
  toast(knownScheme(g)
    ? `${g.title} added`
    : `${g.title} added. Press X on it to set up one-press launch.`, 4500);
}

function settingsHTML() {
  const s = state.settings;
  const when = (iso) => (iso ? ago(Date.parse(iso)).toLowerCase() : 'never');
  return `<div class="sheet settings">
    <div class="info">
      <h1>Settings</h1>
      <button class="setting f" data-act="psLaunch" data-autofocus>
        <span><b>PlayStation opens with</b><i>${s.psLaunch === 'scheme'
          ? 'The PS Remote Play app link. If nothing happens when you launch, switch this.'
          : 'Your Shortcut named "PS Remote Play" (single action: Open App → PS Remote Play).'}</i></span>
        <em>${s.psLaunch === 'scheme' ? 'App link' : 'Shortcut'}</em>
      </button>
      ${native ? '' : `<button class="setting f" data-act="xboxOpen">
        <span><b>Game Pass opens in</b><i>${s.xboxOpen === 'inapp'
          ? 'A browser sheet on top of this menu. Close it to come straight back.'
          : 'Safari itself. Use this if the stream will not start in the sheet.'}</i></span>
        <em>${s.xboxOpen === 'inapp' ? 'This app' : 'Safari'}</em>
      </button>`}
      <button class="setting f" data-act="unhide">
        <span><b>Hidden games</b><i>Bring back everything you have hidden.</i></span>
        <em>${state.hidden.length ? `Unhide ${state.hidden.length}` : 'None'}</em>
      </button>
      <p class="note">Game Pass catalogue synced ${when(synced.xbox)} · PlayStation library synced ${when(synced.ps)}.
        Refresh them on your PC with <b>npm run sync</b>.</p>
    </div>
  </div>`;
}

function settingsAct(o, el) {
  const act = el.dataset.act;
  if (act === 'psLaunch') state.settings.psLaunch = state.settings.psLaunch === 'scheme' ? 'shortcut' : 'scheme';
  else if (act === 'xboxOpen') state.settings.xboxOpen = state.settings.xboxOpen === 'inapp' ? 'safari' : 'inapp';
  else if (act === 'unhide') state.hidden = [];
  save();
  o.el.innerHTML = settingsHTML();
  setFocus(o.el.querySelector(`[data-act="${act}"]`), { instant: true });
}

/* ---------- input ---------- */

function activate(el) {
  if (!el) return;
  react(el, 'press');
  const top = overlays.at(-1);
  if (top?.kind === 'details') return detailsAct(top, el);
  if (top?.kind === 'search') return searchAct(top, el);
  if (top?.kind === 'settings') return settingsAct(top, el);

  const action = el.dataset.action;
  if (action === 'add-phone') return openSearch('appstore');
  if (action === 'open-remote-play') return openRemotePlay();
  if (action === 'tab') return show(el.dataset.tab);
  if (action === 'retro-sys') return openSystem(el.dataset.sys);
  if (action === 'retro-back') return openSystem(null);
  if (action === 'add-rom') return addRoms();
  const g = byId.get(el.dataset.id);
  if (g) launch(g);
}

// LT/RT on a library page: skip to the next or previous starting letter.
let letterTimer;
function jumpLetter(dir) {
  const tiles = [...screenEl().querySelectorAll('.grid .tile[data-id]')];
  const letter = (t) => {
    const c = (byId.get(t.dataset.id)?.title || '').trim().normalize('NFD')[0]?.toUpperCase() || '#';
    return /[A-Z]/.test(c) ? c : '#';
  };
  const i = Math.max(0, tiles.indexOf(focused()));
  if (!tiles.length) return;
  const cur = letter(tiles[i]);
  let j;
  if (dir > 0) {
    j = tiles.findIndex((t, k) => k > i && letter(t) !== cur);
  } else {
    // Back to the start of this letter first, then to the letter before it.
    j = tiles.findIndex((t) => letter(t) === cur);
    if (j === i) j = i === 0 ? -1 : tiles.findIndex((t) => letter(t) === letter(tiles[i - 1]));
  }
  if (j < 0) {
    focused()?.style.setProperty('--bx', '0');
    focused()?.style.setProperty('--by', dir > 0 ? '7px' : '-7px');
    react(focused(), 'bump');
    return;
  }
  setFocus(tiles[j]);
  const el = $('#letter');
  el.textContent = letter(tiles[j]);
  el.classList.add('on');
  clearTimeout(letterTimer);
  letterTimer = setTimeout(() => el.classList.remove('on'), 900);
}

function onAction(action) {
  if (document.body.classList.contains('away')) return;
  document.body.classList.add('pad');
  if (document.body.classList.contains('launching')) {
    if (action === 'b') document.body.classList.remove('launching');
    return;
  }
  const top = overlays.at(-1);

  if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
    // Leave a focused text field before moving on.
    if (document.activeElement?.tagName === 'INPUT') document.activeElement.blur();
    if (!moveFocus(action, scope())) {
      // Nothing further that way: nudge against the edge.
      const el = focused();
      el?.style.setProperty('--bx', action === 'left' ? '-9px' : action === 'right' ? '9px' : '0');
      el?.style.setProperty('--by', action === 'up' ? '-7px' : action === 'down' ? '7px' : '0');
      react(el, 'bump');
    }
    return;
  }
  if ((action === 'lt' || action === 'rt') && !top && tab !== 'home') {
    jumpLetter(action === 'rt' ? 1 : -1);
    return;
  }
  if (action === 'lt' || action === 'rt') {
    for (let i = 0; i < 3; i++) moveFocus(action === 'lt' ? 'up' : 'down', scope());
    return;
  }
  if (action === 'a') return activate(focused());

  if (top) {
    if (action === 'b') closeOverlay();
    else if (top.kind === 'search' && action === 'x') typeKey(top, 'back');
    else if (top.kind === 'search' && action === 'y') typeKey(top, ' ');
    return;
  }

  if (action === 'b') {
    if (tab === 'retro' && retroSys) openSystem(null);
    else if (tab !== 'home') show('home');
    else {
      screenEl().scrollTo({ top: 0, behavior: 'smooth' });
      focusFirst(screenEl());
    }
  } else if (action === 'x') {
    const g = byId.get(focused()?.dataset.id);
    if (g) openDetails(g);
  } else if (action === 'y') openSearch('library');
  else if (action === 'menu') openOverlay('settings', settingsHTML(), renderScreens);
  else if (action === 'lb' || action === 'rb') {
    const i = TABS.findIndex((t) => t.id === tab) + (action === 'rb' ? 1 : -1);
    show(TABS[(i + TABS.length) % TABS.length].id);
  }
}

function initTouch() {
  let pressTimer;
  let longPressed = false;

  document.addEventListener('click', (e) => {
    if (longPressed) {
      longPressed = false;
      return;
    }
    document.body.classList.remove('pad');
    const tabBtn = e.target.closest('#tabs .tab');
    if (tabBtn) {
      while (overlays.length) closeOverlay();
      return show(tabBtn.dataset.tab);
    }
    const icon = e.target.closest('.icon-btn');
    if (icon) {
      while (overlays.length) closeOverlay();
      return onAction(icon.dataset.action === 'search' ? 'y' : 'menu');
    }
    const top = overlays.at(-1);
    // Tapping the dimmed area around a sheet closes it.
    if (top && e.target === top.el && top.kind !== 'search') return closeOverlay();
    const el = e.target.closest('.f');
    if (!el || !scope().contains(el)) return;
    setFocus(el);
    activate(el);
  });

  // Long-press a game for its details.
  document.addEventListener('touchstart', (e) => {
    const el = e.target.closest('.tile[data-id]');
    longPressed = false;
    clearTimeout(pressTimer);
    if (!el || overlays.length) return;
    pressTimer = setTimeout(() => {
      const g = byId.get(el.dataset.id);
      if (!g) return;
      longPressed = true;
      setFocus(el);
      openDetails(g);
    }, 520);
  }, { passive: true });
  for (const type of ['touchend', 'touchmove', 'touchcancel'])
    document.addEventListener(type, () => clearTimeout(pressTimer), { passive: true });

  // Art that fails to load falls back to the title card.
  document.addEventListener('error', (e) => {
    if (e.target.tagName === 'IMG') e.target.closest('.art, .cover')?.classList.add('noimg');
  }, true);
  // Retro box art is looked up by file name and may not exist, so the title card shows until it arrives.
  document.addEventListener('load', (e) => {
    if (e.target.tagName === 'IMG') e.target.closest('.art')?.classList.add('loaded');
  }, true);
}

/* ---------- boot ---------- */

async function boot() {
  renderTabs();
  tick();
  setInterval(tick, 15000);
  onFocusChange((el) => {
    const g = byId.get(el.dataset.id) || overlays.at(-1)?.found?.find((f) => f.id === el.dataset.id);
    if (g) setBackdrop(g);
    if (!overlays.length) renderSpot(el);
    renderHints();
  });

  await loadData();
  renderScreens();
  const want = new URLSearchParams(location.search).get('tab');
  show(TABS.some((t) => t.id === want) ? want : 'home');

  initTouch();
  initInput({
    emit: onAction,
    typing: () => document.activeElement?.tagName === 'INPUT',
    onPad: (connected, name) => {
      $('#pad').classList.toggle('on', connected);
      $('#pad').title = connected ? name : 'No controller detected';
      if (connected) toast('Controller connected');
    },
  });

  // Coming back from a game: refresh "Recently played".
  const refresh = (force) => {
    if (retro.playing() || (force !== true && document.visibilityState !== 'visible')) return;
    document.body.classList.remove('launching', 'away');
    if (!overlays.length) renderScreens();
  };
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('console:return', () => refresh(true));
  // The iPhone app passes on the controller's Home button.
  window.addEventListener('console:home', () => {
    if (retro.playing()) return retro.stop();
    if (document.body.classList.contains('away')) return;
    while (overlays.length) closeOverlay();
    show('home');
  });
  window.addEventListener('pageshow', (e) => e.persisted && refresh());

  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
