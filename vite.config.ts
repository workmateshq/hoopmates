import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works at a sub-path (GitHub Pages: /hoopmates/).
  base: './',
  server: { port: 5180, strictPort: false, host: true },
  build: { target: 'es2022' },
});
