import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // ../shared holds code used by both the client and the server.
  server: { proxy: { '/api': process.env.API_URL || 'http://localhost:4000' }, fs: { allow: ['..'] } },
});
