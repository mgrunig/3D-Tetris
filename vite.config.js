import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Der Build ergibt eine einzige HTML Datei, die auch ohne Webserver läuft.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { chunkSizeWarningLimit: 2000 },
});
