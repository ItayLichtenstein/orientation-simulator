// Serves the 3D world (our copy of Streets GL) under /world, so the demo needs only one address.
// Order: prepared data, then map tiles, then the built engine. A missing file is a plain 404.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../experiments');
const FOLDERS = ['world-data', 'streets-gl/variants/cities', 'streets-gl/build'].map((f) => path.join(ROOT, f));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
const PREPARED = /^\/data\/[\w-]+\/(16|targets)\/\d+\/\d+\.json$/;

export default function serveWorld() {
  return {
    name: 'serve-world',
    configureServer(server) {
      server.middlewares.use('/world', (req, res) => {
        const url = decodeURIComponent(req.url.split('?')[0]);
        if (req.method === 'POST') {
          // Saving prepared data is only for this computer, never through a shared link
          if (!/^localhost(:\d+)?$/.test(req.headers.host || '') || !PREPARED.test(url)) { res.statusCode = 403; res.end(); return; }
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const file = path.join(FOLDERS[0], url);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(JSON.parse(Buffer.concat(chunks).toString())));
            res.end('ok');
          });
          return;
        }
        const name = url === '/' ? '/index.html' : url;
        for (const folder of /^\/(js|index)/.test(name) ? [FOLDERS[2]] : FOLDERS) {
          const file = path.join(folder, name);
          if (!file.startsWith(folder + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
          res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
          res.setHeader('Cache-Control', name.startsWith('/models') ? 'max-age=86400' : 'no-cache');
          fs.createReadStream(file).pipe(res);
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    },
  };
}
