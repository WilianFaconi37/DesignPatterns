import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Gera um único index.html (dados + código embutidos) que abre direto no navegador, sem servidor.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  esbuild: { charset: 'ascii' },
  build: { chunkSizeWarningLimit: 5000 },
});
