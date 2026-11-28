import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
    // commit z hostingu: Cloudflare Pages (CF_PAGES_COMMIT_SHA) alebo Netlify (COMMIT_REF); lokálne „dev“
    __COMMIT__: JSON.stringify((process.env.CF_PAGES_COMMIT_SHA || process.env.COMMIT_REF || 'dev').slice(0, 7)),
  },
});
