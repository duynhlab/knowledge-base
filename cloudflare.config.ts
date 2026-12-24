import { defineConfig } from 'cf/config'

// The site is static files only. An unknown path gets the build's 404.html
// with status 404 instead of an empty answer.
export default defineConfig({
  worker: {
    name: 'knowledge-base',
    compatibilityDate: '2026-12-24',
    assets: { notFoundHandling: '404-page' },
  },
})
