import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import pages from './.generated/catalog.json' with { type: 'json' }
export default defineConfig({
  publicDir: '.generated/public',
  plugins: [
    tanstackStart({
      pages: [
        { path: '/' },
        { path: '/graph/' },
        { path: '/knowledge/' },
        { path: '/timeline/' },
        ...pages.map((p) => ({ path: p.url })),
      ],
      prerender: {
        enabled: true,
        autoStaticPathsDiscovery: false,
        crawlLinks: false,
        concurrency: 5,
        failOnError: true,
        // No retryCount: in this plugin version a retried page is dropped
        // without an error, and the build would pass with pages missing.
        autoSubfolderIndex: true,
      },
    }),
    react(),
    {
      name: 'private-project-memory',
      apply: 'serve',
      async configureServer(server) {
        const url = pathToFileURL(
          resolve('scripts/learning/dashboard.mjs'),
        ).href
        const memory = await import(url)
        server.middlewares.use('/__local/kb', memory.dashboard)
        let running = false
        const tick = async () => {
          if (running) return
          running = true
          try {
            await memory.refresh()
          } catch {
            server.config.logger.warn(
              'KB memory refresh skipped. Check npm run doctor.',
            )
          } finally {
            running = false
          }
        }
        tick()
        const timer = setInterval(tick, 300000)
        timer.unref()
        server.httpServer?.once('close', () => clearInterval(timer))
      },
    },
  ],
  build: { reportCompressedSize: false },
})
