import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      'lucide-react': path.resolve(import.meta.dirname, 'src/shims/lucide-react.tsx'),
      'socket.io-client': path.resolve(import.meta.dirname, 'src/shims/socket.io-client.ts'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
      },
    },
  },
});
