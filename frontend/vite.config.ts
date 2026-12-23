import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Sem a URL, o site publicado chamaria http://localhost:3000. Melhor falhar no deploy.
if (process.env.VERCEL && !process.env.VITE_API_URL) {
  throw new Error('Defina VITE_API_URL nas variáveis do projeto na Vercel e publique novamente.');
}

export default defineConfig({
  plugins: [react()],
});
