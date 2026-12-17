import { defineConfig } from 'vite';
import serveWorld from './tools/serve-world.js';
// allowedHosts: lets a temporary Cloudflare tunnel link (*.trycloudflare.com) reach the dev server.
export default defineConfig({
  plugins: [serveWorld()],
  server: { port: 5173, strictPort: true, allowedHosts: ['.trycloudflare.com'], watch: { ignored: ['**/experiments/**'] } },
  build: { target: 'esnext', rollupOptions: { input: ['index', 'stick', 'terms', 'privacy', 'accessibility', 'credits', '404'].map((f) => `${f}.html`) } },
});
