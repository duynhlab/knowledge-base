import { createFileRoute, notFound } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import catalog from '../../.generated/catalog.json'
import {
  GuideSidebar,
  ChapterInfo,
  Pager,
  Breadcrumb,
} from '../components/GuideNav'
import { ReadingRail, SmallGraph } from '../components/MiniGraph'
import { useReading } from '../components/Reading'
import { Connections } from '../components/Connections'
type Page = (typeof catalog)[number] & {
  headings: { id: string; title: string; level: number }[]
  summary: string
  html: string
  links: string[]
  replacement?: string
}
const pages = import.meta.glob<Page>('../../.generated/pages/*.json', {
  import: 'default',
})

export const Route = createFileRoute('/guides/$')({
  loader: async ({ params }) => {
    const url = '/guides/' + (params._splat || '').replace(/\/$/, '')
    const hit = catalog.find((p) => p.url === url || p.url === url + '/')
    if (!hit) throw notFound()
    return pages[
      '../../.generated/pages/' +
        hit.file.slice(5).replaceAll('/', '~') +
        '.json'
    ]()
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
  const article = useRef<HTMLElement>(null)

  const { read, mark, done } = useReading(p.file)
  const [copy, setCopy] = useState('Copy Markdown')

  useEffect(() => {
    const blocks = article.current!.querySelectorAll('pre[data-lang="mermaid"]')
    if (!blocks.length) return
    const script = document.createElement('script')
    script.src = '/mermaid.min.js'
    script.onload = async () => {
      const m = (window as any).mermaid
      m.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
      })
      for (const block of blocks) {
        if (!block.isConnected) break
        try {
          const { svg } = await m.render(
            'diagram' + crypto.randomUUID().replaceAll('-', ''),
            block.textContent,
          )
          const figure = document.createElement('figure')
          figure.innerHTML = svg
          const zoom = document.createElement('button')
          zoom.textContent = 'Zoom diagram'
          zoom.onclick = () => {
            const d = document.createElement('dialog')
            d.className = 'diagram-view'
            const tools = document.createElement('div')
            const content = document.createElement('div')
            let k = 1
            const vector = figure.querySelector('svg')!
            const original = vector.style.cssText
            const width = Math.max(vector.getBoundingClientRect().width, 880)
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
          block.replaceWith(figure)
        } catch {
          /* Keep the original diagram source. */
        }
      }
    }
    document.body.append(script)
    return () => script.remove()
  }, [p.file])
  return (
    <div className="layout">
      <GuideSidebar page={p} read={read} />
      <div className="doc">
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
        <ChapterInfo page={p} mark={mark} done={done} />
        {p.state !== 'Guide' && <label className="status">{p.state}</label>}
        {p.replacement && (
          <blockquote>
            Archived. <a href={p.replacement}>Read the current guide →</a>
          </blockquote>
        )}
        <article ref={article} dangerouslySetInnerHTML={{ __html: p.html }} />
        <Pager page={p} />
        <Connections file={p.file} links={p.links} />
      </div>
      <ReadingRail file={p.file} links={p.links} headings={p.headings} />
    </div>
  )
}
