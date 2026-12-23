import { build } from 'vite';
import { expect, it, vi } from 'vitest';

it('baut eine Seite, die unter ihrer eigenen Inhaltsrichtlinie läuft', async () => {
  vi.stubEnv('NODE_ENV', 'production'); // Vitest setzt „test“, damit wäre es kein echter Build
  const { output } = await build({ logLevel: 'silent', build: { write: false } });
  const html = output.find((f) => f.fileName === 'index.html').source;
  expect(html).toMatch(/http-equiv="Content-Security-Policy" content="default-src/);
  // Eingebettete Skripte, Styles und data:-Dateien würde die Richtlinie sperren
  expect(html).not.toMatch(/<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/i);
  expect(output.filter((f) => f.fileName.endsWith('.css')).some((f) => /url\(["']?data:/.test(f.source))).toBe(false);
  expect(output.filter((f) => f.fileName.endsWith('.map'))).toEqual([]);
  expect(output.filter((f) => f.type === 'chunk').some((f) => f.code.includes('window.bev'))).toBe(false);
}, 30000);
