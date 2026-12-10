import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), {
    name: 'projo-release-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: process.env.BUILD_VERSION ?? 'dev' }) });
    },
  }],
  define: { 'import.meta.env.VITE_BUILD_VERSION': JSON.stringify(process.env.BUILD_VERSION ?? 'dev') },
  server: {
    port: 5173,
  },
  preview: {
    headers: { 'Cache-Control': 'no-cache' },
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: ['test.projo.gismalink.art', 'projo.gismalink.art'],
  },
});
