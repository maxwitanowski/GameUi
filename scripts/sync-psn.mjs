// Pulls your PlayStation library (games played on your account) into data/psn.json.
//
// 1. Sign in at https://www.playstation.com in a browser.
// 2. Open https://ca.account.sony.com/api/v1/ssocookie and copy the "npsso" value.
// 3. Put it in a .env file next to package.json:   PSN_NPSSO=xxxxxxxx
// 4. node scripts/sync-psn.mjs
//
// The NPSSO is a login credential for your PSN account. .env is gitignored; never commit it.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function readNpsso() {
  if (process.env.PSN_NPSSO) return process.env.PSN_NPSSO.trim();
  try {
    const env = await readFile(join(root, '.env'), 'utf8');
    const m = env.match(/^\s*PSN_NPSSO\s*=\s*"?([A-Za-z0-9]+)"?\s*$/m);
    if (m) return m[1];
  } catch {}
  return null;
}

const npsso = await readNpsso();
if (!npsso) {
  console.error('No PSN_NPSSO found. See the steps at the top of scripts/sync-psn.mjs.');
  process.exit(1);
}

// Same public client the PlayStation mobile app uses (as in the psn-api project).
const AUTH = 'https://ca.account.sony.com/api/authz/v3/oauth';
const CLIENT_ID = '09515159-7237-4370-9b40-3806e67c0891';
const BASIC = 'MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=';
const REDIRECT = 'com.scee.psxandroid.scecompcall://redirect';

const authorize = await fetch(
  `${AUTH}/authorize?` +
    new URLSearchParams({
      access_type: 'offline',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: 'psn:mobile.v2.core psn:clientapp',
    }),
  { headers: { Cookie: `npsso=${npsso}` }, redirect: 'manual' }
);
const code = new URL(authorize.headers.get('location') || 'x://x').searchParams.get('code');
if (!code) {
  console.error('PSN rejected the NPSSO (expired or mistyped). Grab a fresh one and try again.');
  process.exit(1);
}

const tokenRes = await fetch(`${AUTH}/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${BASIC}` },
  body: new URLSearchParams({
    code,
    redirect_uri: REDIRECT,
    grant_type: 'authorization_code',
    token_format: 'jwt',
  }),
});
if (!tokenRes.ok) {
  console.error(`Token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`);
  process.exit(1);
}
const { access_token: token } = await tokenRes.json();

const titles = [];
for (let offset = 0; ; offset += 200) {
  const res = await fetch(
    `https://m.np.playstation.com/api/gamelist/v2/users/me/titles?categories=ps4_game,ps5_native_game&limit=200&offset=${offset}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    console.error(`Game list request failed: ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  const page = await res.json();
  titles.push(...(page.titles || []));
  if (!page.titles?.length || titles.length >= (page.totalItemCount ?? 0)) break;
}

const games = titles.map((t) => {
  const images = t.concept?.media?.images || [];
  const pick = (type) => images.find((im) => im.type === type)?.url || null;
  return {
    id: `ps:${t.titleId}`,
    title: (t.localizedName || t.name || '').replace(/\s+/g, ' ').trim(),
    art: t.localizedImageUrl || t.imageUrl || pick('MASTER'),
    shape: 'square',
    hero: pick('GAMEHUB_COVER_ART') || pick('BACKGROUND_LAYER_ART') || pick('FOUR_BY_THREE_BANNER'),
    platform: t.category === 'ps5_native_game' ? 'PS5' : 'PS4',
    lastPlayed: t.lastPlayedDateTime || null,
    playCount: t.playCount ?? null,
  };
}).filter((g) => g.title);

games.sort((a, b) => (b.lastPlayed || '').localeCompare(a.lastPlayed || ''));
await mkdir(join(root, 'data'), { recursive: true });
await writeFile(
  join(root, 'data', 'psn.json'),
  JSON.stringify({ syncedAt: new Date().toISOString(), games })
);
console.log(`Wrote ${games.length} games to data/psn.json`);
