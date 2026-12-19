// Pulls the Game Pass cloud catalogue into data/xbox.json.
// Usage: node scripts/sync-xbox.mjs [market]   (market defaults to AU)
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const market = (process.argv[2] || 'AU').toUpperCase();
// "All games" list behind the xbox.com/play gallery (the cloud-playable Game Pass set).
const SIGL = '29a81209-df6f-41fd-a528-2ae6b91f719c';

const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
};

const slugify = (s) =>
  s.replace(/[™®©]/g, '').normalize('NFKD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';

const clip = (s, max) => (s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, '') + '...');

const sigl = await getJson(`https://catalog.gamepass.com/sigls/v2?id=${SIGL}&language=en-us&market=${market}`);
const ids = sigl.map((e) => e.id).filter(Boolean);
console.log(`${ids.length} titles in the ${market} cloud list`);

const games = [];
for (let i = 0; i < ids.length; i += 20) {
  const batch = ids.slice(i, i + 20);
  const data = await getJson(
    `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${batch.join(',')}&market=${market}&languages=en-us&MS-CV=DGU1mcuYo0WMMp+F.1`
  );
  for (const p of data.Products || []) {
    const lp = p.LocalizedProperties?.[0];
    if (!lp?.ProductTitle) continue;
    const img = (purpose) => {
      const hit = lp.Images?.find((im) => im.ImagePurpose === purpose);
      return hit ? (hit.Uri.startsWith('//') ? 'https:' + hit.Uri : hit.Uri) : null;
    };
    const poster = img('Poster');
    const square = img('BoxArt') || img('FeaturePromotionalSquareArt') || img('Logo');
    const title = lp.ProductTitle.replace(/\s+/g, ' ').trim();
    games.push({
      id: `xbox:${p.ProductId}`,
      pid: p.ProductId,
      slug: slugify(title),
      title,
      art: poster || square,
      shape: poster ? 'poster' : 'square',
      hero: img('SuperHeroArt') || img('TitledHeroArt') || img('Hero'),
      genre: p.Properties?.Category || null,
      dev: lp.DeveloperName || lp.PublisherName || null,
      desc: clip((lp.ShortDescription || '').replace(/\s+/g, ' ').trim(), 240) || null,
    });
  }
  process.stdout.write(`\r${Math.min(i + 20, ids.length)}/${ids.length}`);
}
console.log();

games.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
await mkdir(join(root, 'data'), { recursive: true });
await writeFile(
  join(root, 'data', 'xbox.json'),
  JSON.stringify({ syncedAt: new Date().toISOString(), market, games })
);
console.log(`Wrote ${games.length} games to data/xbox.json`);
