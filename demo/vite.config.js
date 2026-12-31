import { defineConfig } from 'vite';
import fs from 'node:fs';
import serveWorld from './tools/serve-world.js';
// allowedHosts: lets a temporary Cloudflare tunnel link (*.trycloudflare.com) reach the dev server.
export default defineConfig({
  // the start page needs the names of the areas before their houses arrive (src/start.js)
  define: { __AREA_LIST__: JSON.stringify(JSON.parse(fs.readFileSync(new URL('./src/areas.json', import.meta.url), 'utf8')).map(({ name, region, world }) => ({ name, region, world }))) },
  plugins: [serveWorld()],
  server: { port: 5173, strictPort: true, allowedHosts: ['.trycloudflare.com'], watch: { ignored: ['**/experiments/**'] } },
  build: { target: 'esnext', rollupOptions: { input: ['index', 'stick', 'info', 'admin', '404'].map((f) => `${f}.html`) } },
});
