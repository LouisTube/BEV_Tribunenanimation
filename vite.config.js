import { defineConfig } from 'vite';

/**
 * Inhaltsrichtlinie (CSP) nur für den Build: Der Entwicklungsserver bindet Styles und Live-Neuladen selbst ein.
 * Kommt später eine andere Adresse dazu, etwa die Buchungsschnittstelle, gehört sie in `connect-src`.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
].join('; ');
const contentPolicy = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
};

export default defineConfig({
  // Relative Pfade, damit die Seite später auch in einem Unterordner wie /app/seating läuft
  base: './',
  build: { chunkSizeWarningLimit: 1000 },
  plugins: [contentPolicy],
});
