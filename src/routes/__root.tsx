import {
  createRootRoute,
  useRouterState,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { useEffect, useState, useRef } from 'react'
import { Layers, Search, Sun, Moon } from 'lucide-react'
import Fuse from 'fuse.js'
import catalog from '../../.generated/catalog.json'
import '../style.css'
import '../reader.css'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Duy · Platform Engineering' },
    ],
  }),
  component: Root,
  notFoundComponent: () => (
    <main>
      <h1>Page not found</h1>
      <a href="/guides/">Browse all guides</a>
    </main>
  ),
})
const fuse = new Fuse(catalog, {
  keys: ['title', 'file'],
  threshold: 0.34,
  ignoreLocation: true,
})
function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const current = path.startsWith('/guides/observability/runbooks/')
    ? '/guides/observability/runbooks/'
    : path.startsWith('/guides/proposals/')
      ? '/guides/proposals/'
      : path.startsWith('/guides/')
        ? '/guides/'
        : path
  const dialog = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState('')
  const [body, setBody] = useState<Record<string, string>>({})
  const [dark, setDark] = useState(false)
  const query = q.trim().toLowerCase()
  const terms = query.split(/\s+/)
  const hits = query ? fuse.search(query, { limit: 12 }).map((r) => r.item) : []
  if (query.length > 2 && hits.length < 12)
    for (const p of catalog) {
      const text = body[p.file]
      if (!hits.includes(p) && text && terms.every((w) => text.includes(w)))
        hits.push(p)
      if (hits.length === 12) break
    }
  function open() {
    dialog.current?.showModal()
    if (!Object.keys(body).length)
      fetch('/search.json')
        .then((r) => r.json())
        .then(setBody)
        .catch(() => {})
  }
  useEffect(() => {
    document.documentElement.dataset.ready = 'true'
    setDark(localStorage.getItem('mode') === 'dark')
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        open()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [body])
  return (
    <html lang="en" data-dark={dark}>
      <head>
        <HeadContent />
      </head>
      <body>
        <header>
          <nav>
            <a className="logo" href="/">
              <Layers size={23} />
              duynhlab
            </a>
            <a
              aria-current={current === '/guides/' ? 'page' : undefined}
              href="/guides/"
            >
              Guides
            </a>
            <a
              className="optional"
              aria-current={
                current === '/guides/observability/runbooks/'
                  ? 'page'
                  : undefined
              }
              href="/guides/observability/runbooks/"
            >
              Runbooks
            </a>
            <a
              className="optional"
              aria-current={
                current === '/guides/proposals/' ? 'page' : undefined
              }
              href="/guides/proposals/"
            >
              Decisions
            </a>
            <a
              aria-current={current === '/graph/' ? 'page' : undefined}
              href="/graph/"
            >
              Graph
            </a>
            <a
              className="optional"
              aria-current={current === '/knowledge/' ? 'page' : undefined}
              href="/knowledge/"
            >
              Knowledge
            </a>
            <a
              className="optional"
              aria-current={current === '/timeline/' ? 'page' : undefined}
              href="/timeline/"
            >
              Timeline
            </a>
            <details className="more">
              <summary>More</summary>
              <div>
                <a
                  aria-current={
                    current === '/guides/observability/runbooks/'
                      ? 'page'
                      : undefined
                  }
                  href="/guides/observability/runbooks/"
                >
                  Runbooks
                </a>
                <a
                  aria-current={
                    current === '/guides/proposals/' ? 'page' : undefined
                  }
                  href="/guides/proposals/"
                >
                  Decisions
                </a>
                <a
                  aria-current={current === '/knowledge/' ? 'page' : undefined}
                  href="/knowledge/"
                >
                  Knowledge
                </a>
                <a
                  aria-current={current === '/timeline/' ? 'page' : undefined}
                  href="/timeline/"
                >
                  Timeline
                </a>
              </div>
            </details>
            <button aria-label="Search" className="search" onClick={open}>
              <Search size={16} />
              <span>Search</span> <kbd>⌘ K</kbd>
            </button>
            <button
              aria-label="Toggle theme"
              onClick={() => {
                localStorage.setItem('mode', dark ? 'light' : 'dark')
                setDark(!dark)
              }}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </nav>
        </header>
        <dialog
          ref={dialog}
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close()
          }}
        >
          <section>
            <input
              aria-label="Search docs"
              autoFocus
              placeholder="Search titles, paths and text…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits[0]) location.href = hits[0].url
              }}
            />
            <div className="matches">
              {hits.map((p) => (
                <a key={p.file} href={p.url}>
                  {p.title}
                  <small>
                    {p.state} · {p.file}
                  </small>
                </a>
              ))}
              {!hits.length && (
                <p>
                  {query
                    ? 'No matches yet. Try another term.'
                    : 'Try Envoy Gateway, KEDA or CNPG.'}
                </p>
              )}
            </div>
            <button onClick={() => dialog.current?.close()}>Close · Esc</button>
          </section>
        </dialog>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
