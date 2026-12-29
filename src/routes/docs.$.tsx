import { createFileRoute, notFound } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import catalog from '../../.generated/nav.json'
import {
  ShelfSidebar,
  ChapterInfo,
  Pager,
  Breadcrumb,
  Related,
  locate,
} from '../components/ShelfNav'
import { ReadingRail, SmallGraph } from '../components/MiniGraph'
import { useReading } from '../components/Reading'
import { Connections } from '../components/Connections'
import { checked } from '../search'
type Page = (typeof catalog)[number] & {
  headings: { id: string; title: string; level: number }[]
  summary: string
  links: string[]
  replacement?: string
  replacements?: { title: string; url: string }[]
  tags: Record<string, string>
  facts: { label: string; html: string }[]
  aliases: Record<string, string>
  verified?: string
}
const pages = import.meta.glob<Page>('../../.generated/meta/*.json', {
  import: 'default',
})
// Articles by file, kept out of loader data: what a loader returns is
// serialised into the prerendered page, next to the article itself.
const articles = new Map<string, string>()
// The server reads the article from the index. Guides are reached by full
// page loads, so the browser reads it back from the page; a loader that does
// run there has no article and loads the page whole.
async function article(file: string, url: string) {
  if (articles.has(file)) return
  if (import.meta.env.SSR) {
    const fs = await import('node:fs')
    const name = file.slice(5).replaceAll('/', '~')
    articles.set(
      file,
      fs.readFileSync('.generated/articles/' + name + '.html', 'utf8'),
    )
  } else if (typeof document !== 'undefined') {
    location.assign(url)
    await new Promise(() => {})
  }
}

export const Route = createFileRoute('/docs/$')({
  loader: async ({ params }) => {
    const url = '/docs/' + (params._splat || '').replace(/\/$/, '')
    const hit = catalog.find((p) => p.url === url || p.url === url + '/')
    if (!hit) throw notFound()
    const [page] = await Promise.all([
      pages[
        '../../.generated/meta/' +
          hit.file.slice(5).replaceAll('/', '~') +
          '.json'
      ](),
      article(hit.file, hit.url),
    ])
    return page
  },
  head: ({ loaderData: p }) => ({
    meta: [
      { title: p?.title + ' · duynhlab' },
      { name: 'description', content: p?.summary },
    ],
  }),
  component: Guide,
})
function Guide() {
  const p = Route.useLoaderData()
  const { home, pos } = locate(p)
  const isModule = home?.overview?.file === p.file && p.shelf === 'guides'
  const article = useRef<HTMLElement>(null)
  // On the first load no loader ran in the browser: the article is the one
  // the server rendered, read back before anything changes it.
  if (!articles.has(p.file) && typeof document !== 'undefined')
    articles.set(
      p.file,
      document.querySelector('main article')?.innerHTML ?? '',
    )
  const html = articles.get(p.file) ?? ''

  const { read, mark, done } = useReading(p.file)
  const [copy, setCopy] = useState('Copy Markdown')

  useEffect(() => {
    for (const figure of article.current!.querySelectorAll('figure.diagram')) {
      if (figure.querySelector('button')) continue
      const zoom = document.createElement('button')
      zoom.textContent = 'Zoom diagram'
      zoom.onclick = () => {
        const d = document.createElement('dialog')
        d.className = 'diagram-view'
        const tools = document.createElement('div')
        const content = document.createElement('div')
        let k = 1
        const vector = figure.querySelector<SVGSVGElement | HTMLImageElement>(
          'svg, img',
        )!
        const original = vector.style.cssText
        // A drawn image opens at its own size, where its labels are legible.
        const width =
          vector instanceof HTMLImageElement
            ? vector.naturalWidth
            : Math.max(vector.getBoundingClientRect().width, 880)
        function resize() {
          vector.style.maxWidth = 'none'
          vector.style.width = width * k + 'px'
          vector.style.height = 'auto'
        }
        for (const [text, factor] of [
          ['−', 0.8],
          ['+', 1.25],
          ['Close', 0],
        ] as const) {
          const b = document.createElement('button')
          b.textContent = text
          b.onclick = () => {
            if (!factor) return d.close()
            k = Math.min(5, Math.max(0.35, k * factor))
            resize()
          }
          tools.append(b)
        }
        d.onclose = () => {
          vector.style.cssText = original
          figure.prepend(vector)
          d.remove()
        }
        content.append(vector)
        d.append(tools, content)
        document.body.append(d)
        d.showModal()
        resize()
      }
      figure.append(zoom)
    }
  }, [p.file])
  // A heading that was renamed keeps answering to its old anchor.
  useEffect(() => {
    const next = p.aliases[decodeURIComponent(location.hash.slice(1))]
    if (next) location.replace('#' + next)
  }, [p.file])
  return (
    <div className="layout">
      <ShelfSidebar page={p} read={read} />
      <div
        className="doc"
        data-module={
          isModule ? 'true' : undefined
        }
      >
        <div className="meta">
          <Breadcrumb page={p} />
          <SmallGraph file={p.file} links={p.links} />
          <a href={'/raw/' + p.file}>Raw .md</a>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  await (await fetch('/raw/' + p.file)).text(),
                )
                setCopy('Copied')
              } catch {
                setCopy('Open Raw .md')
              }
            }}
          >
            {copy}
          </button>
        </div>
        <ChapterInfo page={p} mark={mark} done={done}>
          <div className="tags">
            {p.state !== 'Guide' && <label className="status">{p.state}</label>}
            {Object.entries(p.tags).map(([key, value]) => {
              if (pos >= 0 && key === 'type' && value === 'chapter') return null
              return (
                <label key={key} data-tag={key} data-value={value}>
                  {key === 'type'
                    ? isModule ? 'Module' : value
                    : key === 'audience' ? value : key + ': ' + value}
                </label>
              )
            })}
            {p.severity.map((level) => (
              <label key={level} data-tag="severity" data-value={level}>
                severity: {level}
              </label>
            ))}
            {p.verified !== undefined && (
              <a
                className="checked"
                href={'/docs/?verified=' + (p.verified ? 'yes' : 'no')}
                title={p.verified || checked(p.verified)}
              >
                {checked(p.verified)}
              </a>
            )}
          </div>
        </ChapterInfo>
        {p.historical && !p.replacement && (
          <blockquote>
            {p.state}. Kept as history, not as current guidance: see Page
            details below for what replaced it.
          </blockquote>
        )}
        {p.replacements?.length ? (
          <blockquote>
            {p.state}. Read what replaced it:{' '}
            {p.replacements.map((r, i) => (
              <span key={r.url}>
                {i > 0 && ', '}
                <a href={r.url}>{r.title}</a>
              </span>
            ))}
          </blockquote>
        ) : null}
        <article ref={article} dangerouslySetInnerHTML={{ __html: html }} />
        {p.facts.length > 0 && (
          <details className="facts">
            <summary>Page details</summary>
            <dl>
              {p.facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd dangerouslySetInnerHTML={{ __html: fact.html }} />
                </div>
              ))}
            </dl>
          </details>
        )}
        <Pager page={p} />
        <Related page={p} />
        <Connections file={p.file} links={p.links} />
      </div>
      <ReadingRail file={p.file} links={p.links} headings={p.headings} />
    </div>
  )
}
