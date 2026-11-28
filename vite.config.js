import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
    // Netlify nastaví COMMIT_REF pri builde; lokálne „dev“
    __COMMIT__: JSON.stringify((process.env.COMMIT_REF || 'dev').slice(0, 7)),
  },
});
