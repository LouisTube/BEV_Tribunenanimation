import { defineConfig } from 'vite';

export default defineConfig({
  // Relative Pfade, damit die Seite später auch in einem Unterordner wie /app/seating läuft
  base: './',
  build: { chunkSizeWarningLimit: 1000 },
});
