// Plays the web server on this computer: dist/ over gzip, with the delay of a real network. node tools/serve-site.mjs [port] [delay ms]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const [port = 8095, delay = 80] = process.argv.slice(2).map(Number);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
let sent = 0, requests = 0;
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/__sent') { res.end(JSON.stringify({ requests, megabytes: sent / 1e6 })); return; }
  const file = path.join(SITE, url.endsWith('/') ? `${url}index.html` : url);
  setTimeout(() => {
    requests++;
    if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
    const type = TYPES[path.extname(file)];
    let body = fs.readFileSync(file);
    res.setHeader('Content-Type', type || 'application/octet-stream');
    if (/text|json/.test(type)) { body = zlib.gzipSync(body); res.setHeader('Content-Encoding', 'gzip'); }
    sent += body.length;
    res.end(body);
  }, delay);
}).listen(port, '127.0.0.1');
