import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Deux pages : l'app des enfants (index.html) et le module admin (admin.html → /admin)
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), admin: resolve(import.meta.dirname, 'admin.html') },
    },
  },
  // `npm run dev` : l'API tourne sur le serveur Node local (npm run dev:server)
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
});
