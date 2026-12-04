import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// ローカルでは /api をAPI（localhost:8080）へ転送する。
// 本番ではFirebase Hostingが同じ /api をCloud Runへ転送するので、画面側のコードは同じまま動く。
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080' } },
});
