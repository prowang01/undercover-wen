import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    // Sous Windows (dossiers synchronisés type OneDrive), des écritures peuvent échapper au watcher natif
    // et Vite sert alors un module périmé (écran blanc). Le polling évite ce cas.
    watch: { usePolling: true, interval: 300 },
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
