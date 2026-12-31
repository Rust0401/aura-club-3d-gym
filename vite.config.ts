import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const isSingle = mode === 'singlefile';
  return {
    base: './',
    plugins: isSingle ? [viteSingleFile()] : [],
    build: {
      outDir: isSingle ? 'dist-single' : 'dist',
      emptyOutDir: true,
      target: 'es2022',
      assetsInlineLimit: isSingle ? 100_000_000 : 4096,
      chunkSizeWarningLimit: 1500
    }
  };
});
