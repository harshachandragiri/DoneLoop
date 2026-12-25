import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://127.0.0.1:53000';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 55173, strictPort: true, proxy: { '/api': api, '/health': api } },
});
