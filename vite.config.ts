import { defineConfig } from 'vite';

// duas páginas: o jogo e o visor de animações do colosso
export default defineConfig({ build: { rolldownOptions: { input: { jogo: 'index.html', animacoes: 'animacoes.html' } } } });
