// Tiny static server for trying the launcher on your PC or over Wi-Fi.
// Usage: node scripts/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname, sep } from 'node:path';
import { networkInterfaces } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2]) || 5196;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const PUBLIC = ['index.html', 'play.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'js', 'data', 'icons'];

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') path = '/index.html';
  const rel = normalize(path).replace(/^[\\/]+/, '');
  if (rel.includes('..') || !PUBLIC.includes(rel.split(sep)[0])) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(join(root, rel));
    res.writeHead(200, {
      'Content-Type': TYPES[extname(rel)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => {
  console.log(`Console menu running at http://localhost:${port}`);
  for (const list of Object.values(networkInterfaces()))
    for (const ni of list || [])
      if (ni.family === 'IPv4' && !ni.internal) console.log(`  on your Wi-Fi: http://${ni.address}:${port}`);
});
