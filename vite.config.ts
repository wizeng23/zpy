import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const server = `http://localhost:${process.env.PORT ?? 8080}`;

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  css: {
    preprocessorOptions: {
      scss: { loadPaths: ['src/styles'] },
    },
  },
  build: {
    outDir: 'dist/ui',
    // keep clear of /static, which holds the unhashed images from public/
    assetsDir: 'build',
    sourcemap: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': server,
      // a game's page and its websocket share a url; only proxy the websocket
      '/zpy': {
        target: server,
        ws: true,
        bypass: req => req.headers.upgrade ? undefined : '/index.html',
      },
    },
  },
});
