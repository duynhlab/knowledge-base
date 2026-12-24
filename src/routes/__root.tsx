import {
  createRootRoute,
  useRouterState,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { useEffect, useState, useRef } from 'react'
import { Layers, Search, Sun, Moon } from 'lucide-react'
import { SearchBox } from '../components/SearchBox'
// The public record: it leaves out the address of the docs repository.
import version from '../../.generated/public/version.json'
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
// Notes and their timeline are read from this machine by the dev server.
const local = import.meta.env.DEV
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
  const [dark, setDark] = useState(false)
  const open = () => dialog.current?.showModal()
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
  }, [])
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
            {local && (
              <a
                className="optional"
                aria-current={current === '/knowledge/' ? 'page' : undefined}
                href="/knowledge/"
              >
                Knowledge
              </a>
            )}
            {local && (
              <a
                className="optional"
                aria-current={current === '/timeline/' ? 'page' : undefined}
                href="/timeline/"
              >
                Timeline
              </a>
            )}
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
                {local && (
                  <a
                    aria-current={
                      current === '/knowledge/' ? 'page' : undefined
                    }
                    href="/knowledge/"
                  >
                    Knowledge
                  </a>
                )}
                {local && (
                  <a
                    aria-current={current === '/timeline/' ? 'page' : undefined}
                    href="/timeline/"
                  >
                    Timeline
                  </a>
                )}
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
        <SearchBox dialog={dialog} />
        <Outlet />
        <footer className="site-foot">
          {'docs ' + version.docs.ref.slice(0, 7) + ' · ' + version.docs.branch}
        </footer>
        <Scripts />
      </body>
    </html>
  )
}
