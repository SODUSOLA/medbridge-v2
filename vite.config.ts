import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/** Serves the Vercel functions in /api during `npm run dev`, so local and deployed behave the same. */
function localApi(): Plugin {
  return {
    name: 'medbridge-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/([a-z0-9-]+)(?:\?|$)/i);
        if (!m) return next();
        try {
          const mod = await import(`${pathToFileURL(resolve(__dirname, 'api', `${m[1]}.js`)).href}?t=${Date.now()}`);
          await mod.default(req, res);
        } catch (e) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  server: { port: 5173, open: true },
});
