import { cpSync, createReadStream, existsSync, realpathSync } from 'node:fs';
import { join, normalize } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const api = 'http://127.0.0.1:53000';
const fonts = join(realpathSync(join(import.meta.dirname, 'node_modules/@excalidraw/excalidraw')), 'dist/prod/fonts');
/** Serves the drawing board's fonts from our own address. The 13 MB Chinese font stays out. */
const boardFonts = (): Plugin => ({
  name: 'board-fonts',
  configureServer: (server) => void server.middlewares.use('/board/fonts', (req, res, next) => {
    const file = join(fonts, normalize(decodeURIComponent((req.url ?? '').split('?')[0]!)));
    if (file.startsWith(fonts) && file.endsWith('.woff2') && existsSync(file)) createReadStream(file).pipe(res.setHeader('content-type', 'font/woff2'));
    else next();
  }),
  // Its second choice is a public server. Our security policy blocks that, and a drawing should not tell anyone else about the learner.
  transform: (code, id) => (id.includes('@excalidraw/excalidraw') && code.includes('https://esm.sh/') ? { code: code.replace(/`https:\/\/esm\.sh\/[^;]*?\/dist\/prod\/`/, 'new URL("/board/", location.origin).href'), map: null } : undefined),
  writeBundle: ({ dir }) => cpSync(fonts, join(dir!, 'board/fonts'), { recursive: true, filter: (from) => !from.includes('Xiaolai') }),
});
export default defineConfig({
  plugins: [react(), tailwindcss(), boardFonts()],
  optimizeDeps: { exclude: ['@excalidraw/excalidraw'] },
  server: { port: 55173, strictPort: true, proxy: { '/api': api, '/health': api } },
});
