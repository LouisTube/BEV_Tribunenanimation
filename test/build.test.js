import { build } from 'vite';
import { expect, it, vi } from 'vitest';

it('baut Seiten, die unter der Inhaltsrichtlinie des Servers laufen', async () => {
  vi.stubEnv('NODE_ENV', 'production'); // Vitest setzt „test“, damit wäre es kein echter Build
  const { output } = await build({ logLevel: 'silent', build: { write: false } });
  const code = output.filter((f) => f.type === 'chunk');
  for (const page of ['index.html', 'intern.html']) {
    const html = output.find((f) => f.fileName === page).source;
    // Eingebettete Skripte, Styles und data:-Dateien würde die Richtlinie sperren
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/i);
  }
  expect(output.filter((f) => f.fileName.endsWith('.css')).some((f) => /url\(["']?data:/.test(f.source))).toBe(false);
  expect(output.filter((f) => f.fileName.endsWith('.map'))).toEqual([]);
  expect(code.some((f) => f.code.includes('window.bev') || /\.innerHTML\s*=/.test(f.code))).toBe(false);
  // Der interne Bereich lädt kein Three.js
  const seen = new Set();
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    code.find((f) => f.fileName === name)?.imports.forEach(walk);
  };
  walk(code.find((f) => f.isEntry && f.facadeModuleId.endsWith('intern.html')).fileName);
  expect(code.filter((f) => seen.has(f.fileName)).some((f) => f.code.includes('WebGLRenderer'))).toBe(false);
}, 30000);
