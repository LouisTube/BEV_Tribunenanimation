import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

/** Buchungsserver im selben Prozess: `npm run dev` startet alles. Änderungen am Server brauchen einen Neustart. */
const bookingServer = {
  name: 'buchungsserver',
  apply: 'serve',
  async configureServer(vite) {
    if (process.env.VITEST) return;
    process.env.TZ = 'Europe/Berlin';
    process.env.PUBLIC_URL ||= 'http://localhost:5173'; // Links in den Testmails
    const { openServer } = await import('./server/open.js');
    const { app } = await openServer();
    await app.ready();
    vite.middlewares.use((req, res, next) => {
      if (req.url.startsWith('/api/')) return app.routing(req, res);
      const page = { '/bestellung': '/index.html', '/intern': '/intern.html' }[req.url.split('?')[0]];
      if (page) req.url = page;
      return next();
    });
    vite.httpServer?.once('close', () => app.close());
  },
};

/** Fertig gepackte Fassungen neben jede Textdatei legen, damit der Server nicht bei jeder Anfrage packt. */
const precompress = {
  name: 'vorpacken',
  apply: 'build',
  writeBundle({ dir }) {
    for (const file of readdirSync(dir, { recursive: true })) {
      if (!/\.(js|css|html|svg)$/.test(file)) continue;
      const data = readFileSync(join(dir, file));
      writeFileSync(join(dir, `${file}.br`), brotliCompressSync(data));
      writeFileSync(join(dir, `${file}.gz`), gzipSync(data, { level: 9 }));
    }
  },
};

export default defineConfig({
  build: { chunkSizeWarningLimit: 1000, rolldownOptions: { input: ['index.html', 'intern.html'] } },
  plugins: [bookingServer, precompress],
});
