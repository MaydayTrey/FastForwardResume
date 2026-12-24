import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // In development the interface runs on Vite's port and forwards API calls
  // to the local server. "npm start" serves the built interface instead.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:4310', changeOrigin: true } } },
  build: { outDir: 'dist', emptyOutDir: true },
});
