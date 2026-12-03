import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
  server: {
    port: 3001,
    strictPort: true,
  },
  preview: {
    port: 3002,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        // Función y no objeto: con la forma de objeto, Rollup metía en vendor-recharts dependencias compartidas
        // (clsx) y el gráfico (~400 kB) se descargaba al abrir la app aunque solo lo usan Informes y Resultados.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react'
          // clsx la usan la app y recharts: si no se fija acá, Rollup la mete en vendor-recharts y lo arrastra al inicio
          if (/node_modules\/(clsx|tailwind-merge)\//.test(id)) return 'vendor-react'
          if (id.includes('node_modules/@tanstack/')) return 'vendor-query'
          if (id.includes('node_modules/@supabase/')) return 'vendor-supabase'
          if (/node_modules\/(recharts|recharts-scale|react-smooth|decimal\.js-light|d3-[^/]+|victory-vendor|lodash)\//.test(id)) return 'vendor-recharts'
          if (id.includes('node_modules/zustand/')) return 'vendor-zustand'
          return undefined
        },
      },
    },
  },
})