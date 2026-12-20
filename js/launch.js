import { state } from './store.js';

// App links that open a game directly, keyed by App Store bundle id.
// iOS gives web pages no way to look these up, so only well-documented ones are listed;
// anything else falls back to a Shortcut or the App Store page.
const KNOWN_SCHEMES = {
  'com.mojang.minecraftpe': 'minecraft://',
  'com.roblox.robloxmobile': 'roblox://',
  'com.innersloth.amongus': 'amongus://',
  'com.miHoYo.GenshinImpact': 'genshin://',
  'com.valvesoftware.SteamLink17': 'steamlink://',
  'com.valvesoftware.Steam': 'steam://',
  'com.rileytestut.Delta': 'delta://',
  'com.libretro.dist.RetroArch': 'retroarch://',
  'org.ppsspp.ppsspp-free': 'ppsspp://',
};

// Set when the menu runs inside the iPhone app (ios/), which plays cloud games full screen itself.
export const native = window.webkit?.messageHandlers?.console || null;

export const knownScheme = (game) => KNOWN_SCHEMES[game.bundleId] || null;

const shortcut = (name) => `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;

// How a phone game will be opened, after resolving "auto".
export function phoneMethod(game) {
  const mode = game.launch?.mode || 'auto';
  if (mode === 'auto') return knownScheme(game) ? 'scheme' : 'store';
  return mode;
}

export function launchUrl(game) {
  if (game.source === 'xbox') {
    const url = `https://www.xbox.com/play/launch/${game.slug}/${game.pid}`;
    if (native) return url;
    // webapp:// asks iOS for the Xbox Cloud Gaming icon the user added to the Home Screen.
    if (state.settings.xboxOpen === 'webapp') return url.replace('https://', 'webapp://');
    return state.settings.xboxOpen === 'safari' ? 'x-safari-' + url : url;
  }
  if (game.source === 'ps') {
    return state.settings.psLaunch === 'shortcut' ? shortcut('PS Remote Play') : 'com.playstation.remoteplay.sceappcall://';
  }
  switch (phoneMethod(game)) {
    case 'scheme':
      return game.launch?.scheme || knownScheme(game);
    case 'shortcut':
      return shortcut(game.title);
    default:
      return `itms-apps://apps.apple.com/app/id${game.trackId}`;
  }
}

export function launchNote(game) {
  if (game.source === 'xbox') return `Starting ${game.title} on Xbox Cloud Gaming`;
  if (game.source === 'ps') return `Opening PS Remote Play — pick ${game.title} on your console`;
  if (phoneMethod(game) === 'store') return `Opening ${game.title} in the App Store — tap Open`;
  return `Opening ${game.title}`;
}

// Navigates to the launch link. Resolves false if we are still on screen shortly after,
// which is what a link iOS could not open looks like.
export function openLink(url) {
  if (native) {
    // A cloud game plays on top of the menu; "away" keeps the controller from steering the menu underneath.
    if (url.startsWith('http')) document.body.classList.add('away');
    return native.postMessage({ type: 'open', url }).then(Boolean, () => false);
  }
  return new Promise((resolve) => {
    let left = false;
    const onHide = () => {
      if (document.visibilityState === 'hidden') left = true;
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', () => (left = true), { once: true });
    window.location.href = url;
    setTimeout(() => {
      document.removeEventListener('visibilitychange', onHide);
      resolve(left || document.visibilityState === 'hidden' || !document.hasFocus());
    }, 1800);
  });
}
