// Makes the folder for a web server: the demo, the built engine, the map tiles and the prepared data.
// The keys in .env never get in: the build runs with empty ones, and the result is searched for them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const DEMO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(DEMO, '../experiments');
const SITE = path.join(DEMO, 'dist');
const hash = createHash('sha256');
const prepared = path.join(DATA, 'world-data/data');
for (const f of fs.readdirSync(prepared, { recursive: true }).sort()) if (f.endsWith('.json') || f.endsWith('.png')) hash.update(f).update(fs.readFileSync(path.join(prepared, f)));
hash.update('squares: gzip'); // so an open page with an engine that cannot read them keeps its own folder
const WORLD = `world-${hash.digest('hex').slice(0, 8)}`; // a new name whenever the data changes (src/world.js)

execFileSync('python3', [path.join(DEMO, 'tools/daily/guard.py')], { stdio: 'inherit' });
execFileSync('npx', ['vite', 'build', '--emptyOutDir'], {
  cwd: DEMO, stdio: 'inherit', env: { ...process.env, VITE_GOOGLE_MAPS_KEY: '', VITE_CESIUM_ION_TOKEN: '', VITE_WORLD: `/${WORLD}` },
});
// Same order as tools/serve-world.js: the first folder wins, so it is copied last
for (const folder of ['streets-gl/build', 'streets-gl/variants/cities', 'world-data']) {
  fs.cpSync(path.join(DATA, folder), path.join(SITE, WORLD), { recursive: true, filter: (f) => !path.basename(f).startsWith('.') });
}
fs.copyFileSync(path.join(DATA, 'streets-gl/build/index.html'), path.join(SITE, WORLD, 'index.html'));
// The map squares are packed here, half the size: the web server packs only kinds of files it knows. The engine sees by the first bytes whether a square is packed (PBFVectorFeatureProvider)
const squares = path.join(SITE, WORLD, 'tiles');
for (const f of fs.readdirSync(squares, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const file = path.join(f.parentPath, f.name), body = fs.readFileSync(file);
  if (body[0] !== 0x1f || body[1] !== 0x8b) fs.writeFileSync(file, gzipSync(body, { level: 9 }));
}
fs.writeFileSync(path.join(SITE, '_headers'), [
  '/*', '  X-Robots-Tag: noindex', '  X-Content-Type-Options: nosniff',
  "  Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  '  Referrer-Policy: strict-origin-when-cross-origin', '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
  ...['/assets/*', `/${WORLD}/js/*`].flatMap((p) => [p, '  Cache-Control: public, max-age=31536000, immutable']),
  ...[`/${WORLD}/textures/*`, `/${WORLD}/models/*`, `/${WORLD}/tiles/*`, `/${WORLD}/data/*`].flatMap((p) => [p, '  Cache-Control: public, max-age=86400']),
].join('\n') + '\n');

const envFile = path.join(DEMO, '.env');
const secrets = fs.existsSync(envFile)
  ? fs.readFileSync(envFile, 'utf8').split('\n').filter((l) => /^\w+=/.test(l) && !l.startsWith('VITE_ESRI_KEY=')) // the Esri key is public by design (src/esri.js)
   .map((l) => l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')).filter((v) => v.length > 8) : [];
let count = 0, bytes = 0, largest = 0;
for (const f of fs.readdirSync(SITE, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const body = fs.readFileSync(path.join(f.parentPath, f.name));
  if (secrets.some((s) => body.includes(s))) { fs.rmSync(SITE, { recursive: true }); throw new Error(`A key was found in ${f.name}. The folder was deleted.`); }
  count++; bytes += body.length; largest = Math.max(largest, body.length);
}
console.log(`dist: ${count} files, ${(bytes / 1e6).toFixed(0)} MB, largest ${(largest / 1e6).toFixed(1)} MB, ${secrets.length} keys checked`);
