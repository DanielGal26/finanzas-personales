import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { serviceWorker } from './service-worker.ts'

// El sitio publicado no puede contactar a ningún otro servidor.
const csp = {
  name: 'csp',
  apply: 'build' as const,
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend' as const,
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'",
      },
    },
  ],
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), csp, serviceWorker()],
  // Todo como archivo: la política de seguridad no admite fuentes incrustadas.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
  test: { include: ['src/**/*.test.ts'], env: { TZ: 'America/Mexico_City' } },
})
