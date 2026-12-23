import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'

/** Código que corre en el navegador. Guarda todo al instalar y responde sin red. */
const source = (version: string, files: string[]) => `const CACHE = 'finanzas-${version}'
const FILES = ${JSON.stringify(files)}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('finanzas-') && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting()
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  const wanted = request.mode === 'navigate' ? './' : request
  event.respondWith(
    caches
      .open(CACHE)
      // ignoreVary: si el servidor manda "Vary: Origin", los scripts guardados no se encontrarían.
      .then((cache) => cache.match(wanted, { ignoreSearch: true, ignoreVary: true }))
      .then((saved) => saved ?? fetch(request)),
  )
})
`

/** Genera sw.js con la lista exacta de archivos del build. */
export function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved: (config) => {
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle: () => {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(outDir, join(entry.parentPath, entry.name)))
        .filter((file) => file !== 'sw.js' && file !== '_headers')
        .sort()
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)))
      // "./" en vez de index.html: algunos hospedajes redirigen ese nombre.
      const urls = files.map((file) => (file === 'index.html' ? './' : `./${file}`))
      const script = source('', urls)
      writeFileSync(join(outDir, 'sw.js'), source(hash.update(script).digest('hex').slice(0, 12), urls))
    },
  }
}
