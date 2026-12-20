// Runs inside play.html: pulls one game out of this device's storage and hands it to EmulatorJS.
import { getRom } from './romdb.js';

const DATA = 'https://cdn.emulatorjs.org/4.2.3/data/';
const q = new URLSearchParams(location.search);
const tell = (type) => parent.postMessage({ type }, location.origin);

function fail(text) {
  document.getElementById('game').innerHTML = `<p class="msg"></p>`;
  document.querySelector('.msg').textContent = text;
}

const rom = await getRom(q.get('id')).catch(() => null);
if (!rom) {
  fail('This game\'s file is no longer on the phone. Remove it and add it again.');
} else {
  const file = q.get('file') || 'game';
  window.EJS_player = '#game';
  window.EJS_core = q.get('core');
  window.EJS_gameUrl = new File([rom], file);
  window.EJS_gameName = file.replace(/\.[^.]+$/, '');
  window.EJS_pathtodata = DATA;
  window.EJS_startOnLoaded = true;
  window.EJS_disableAutoLang = true;
  window.EJS_color = '#5b6070';
  window.EJS_backgroundColor = '#000';
  // With the controller clamped on, the touch buttons only cover the picture.
  if (q.get('pad')) window.EJS_defaultOptions = { 'virtual-gamepad': 'disabled' };
  window.EJS_ready = () => window.EJS_emulator.on('exit', () => tell('retro:exit'));
  window.EJS_onGameStart = () => tell('retro:started');

  const script = document.createElement('script');
  script.src = DATA + 'loader.js';
  script.onerror = () => fail('The emulator could not be downloaded. Connect to the internet once and it is kept for offline play.');
  document.body.append(script);
}
