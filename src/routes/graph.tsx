import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useEffect, useMemo } from 'react'
import {
  ArrowUpRight,
  Network,
  X,
  ArrowDownLeft,
  ArrowUpRight as Out,
} from 'lucide-react'
import catalog from '../../.generated/nav.json'
import graph from '../../.generated/graph.json'
import { useNotebook } from '../components/useNotebook'
import { GraphTuning, useTuning } from '../components/GraphTuning'
import { GraphCanvas, palette } from '../components/GraphCanvas'
// The view lives in the address, so a reload, Back and a shared link all
// return to it. A link that carries only `file` opens that page at one hop.
type View = {
  file?: string
  mode?: '3d'
  hops?: number
  group?: string
  hideIndex?: boolean
}
export const Route = createFileRoute('/graph')({
  validateSearch: (s: Record<string, unknown>): View => ({
    file: typeof s.file === 'string' ? s.file : undefined,
    mode: s.mode === '3d' ? '3d' : undefined,
    hops: [0, 1, 2].includes(s.hops as number) ? (s.hops as number) : undefined,
    group:
      typeof s.group === 'string' && s.group in palette ? s.group : undefined,
    hideIndex: s.hideIndex === true || undefined,
  }),
  component: Explorer,
  head: () => ({ meta: [{ title: 'Knowledge graph · duynhlab' }] }),
})
const { nodes, edges } = graph
const all = nodes.map((_, i) => i)
const adjacent = nodes.map(() => new Set<number>())
for (const [a, b] of edges) {
  adjacent[a].add(b)
  adjacent[b].add(a)
}
const rank = (a: number, b: number) => nodes[b].degree - nodes[a].degree
// The most linked pages: catalogs, indexes and audits that touch every area.
// Walking through one at the second hop pulls in most of the graph.
const busy = [...all].sort(rank)[Math.floor(all.length * 0.03)]
const hubs = new Set(all.filter((i) => nodes[i].degree >= nodes[busy].degree))
function reach(focus: number, hops: number, skip: boolean) {
  const seen = new Set([focus])
  for (let step = 0; step < hops; step++)
    for (const id of [...seen]) {
      if (skip && step > 0 && id !== focus && hubs.has(id)) continue
      for (const n of adjacent[id]) seen.add(n)
    }
  return seen
}
function Explorer() {
  const tuning = useTuning()
  // The page is prerendered without an address; read it once mounted.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const params: View = Route.useSearch()
  const view = mounted ? params : {}
  const navigate = useNavigate({ from: '/graph' })
  const go = (patch: View, replace = true) =>
    navigate({
      search: (prev) => ({ ...prev, ...patch }),
      replace,
      resetScroll: false,
    })
  const focus = view.file ? catalog.findIndex((p) => p.file === view.file) : -1
  const unknown = Boolean(view.file) && focus < 0
  const hops = focus < 0 ? 0 : (view.hops ?? 1)
  const group = view.group ?? ''
  const three = view.mode === '3d'
  const skip = Boolean(view.hideIndex)
  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState(0)
  useEffect(() => {
    setDirection(edges.some(([, b]) => b === focus) ? 0 : 1)
  }, [focus])
  // Choosing a page is a step in history; the switches around it are not.
  const choose = (id: number) => {
    setQuery('')
    go(
      {
        file: id < 0 ? undefined : catalog[id].file,
        hops: undefined,
        group: undefined,
      },
      false,
    )
  }
  const subset = useMemo(() => {
    const within = reach(focus, hops, skip)
    const ids = all.filter(
      (i) => (!hops || within.has(i)) && (!group || nodes[i].group === group),
    )
    const show = new Set(ids)
    return {
      ids,
      edges: edges.filter(([a, b]) => show.has(a) && show.has(b)),
      // What the hub filter leaves out, so the count is never silent.
      held: skip && hops > 1 ? reach(focus, hops, false).size - within.size : 0,
    }
  }, [focus, hops, group, skip])
  const related = [
    edges.filter(([, b]) => b === focus).map(([a]) => a),
    edges.filter(([a]) => a === focus).map(([, b]) => b),
  ]
  const q = query.trim().toLowerCase()
  const results = q
    ? all
        .filter((i) =>
          (catalog[i].title + ' ' + catalog[i].file).toLowerCase().includes(q),
        )
        .sort(
          (a, b) =>
            Number(catalog[b].title.toLowerCase() === q) -
              Number(catalog[a].title.toLowerCase() === q) || rank(a, b),
        )
    : focus < 0
      ? [...subset.ids].sort(rank)
      : related[direction].sort(rank)
  const page = catalog[focus]
  // Summaries are not in the navigation index every page loads.
  const [summaries, setSummaries] = useState<Record<string, string>>({})
  useEffect(() => {
    fetch('/catalog.json')
      .then((r) => r.json())
      .then((all: { file: string; summary: string }[]) =>
        setSummaries(Object.fromEntries(all.map((p) => [p.file, p.summary]))),
      )
      .catch(() => {})
  }, [])
  const { data } = useNotebook()
  const notes =
    data?.groups
      ?.flatMap((g) => g.items)
      .filter((r) => r.target === page?.file) ?? []
  return (
    <main className="explorer">
      <div className="graph-top">
        <h1>
          <Network size={23} />
          Knowledge graph
        </h1>
        <span>
          {subset.ids.length.toLocaleString('en-US')} pages ·{' '}
          {subset.edges.length.toLocaleString('en-US')} links
          {subset.held > 0 && <> · {subset.held} more through hubs</>}
        </span>
        <GraphTuning {...tuning} />
        <div className="switch">
          {['2D', '3D'].map((s, i) => (
            <button
              key={s}
              aria-pressed={three === !!i}
              onClick={() => go({ mode: i ? '3d' : undefined })}
            >
              {s}
            </button>
          ))}
        </div>
        {page && (
          <div className="switch">
            {['All', '1 hop', '2 hops'].map((s, i) => (
              <button
                key={s}
                aria-pressed={i === hops}
                onClick={() => go({ hops: i })}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {page && hops === 2 && (
          <div className="switch">
            <button
              aria-pressed={skip}
              title="Do not walk on through catalogs, indexes and audits at the second hop"
              onClick={() => go({ hideIndex: skip ? undefined : true })}
            >
              {skip ? 'Show all' : 'Skip hubs'}
            </button>
          </div>
        )}
      </div>
      {unknown && (
        <p className="graph-note" role="status">
          No page at <code>{view.file}</code> in this index: showing the whole
          graph. <a href="/guides/">Browse guides</a>
        </p>
      )}
      <div className="graph-grid">
        <div className="graph-left">
          <GraphCanvas
            tuning={tuning.tuning}
            {...subset}
            three={three}
            focus={focus}
            select={choose}
          />
          <div className="legend">
            {Object.entries(palette).map(([s, color]) => (
              <button
                key={s}
                aria-pressed={group === s}
                onClick={() =>
                  go({
                    file: undefined,
                    hops: undefined,
                    group: group === s ? undefined : s,
                  })
                }
              >
                <i style={{ background: color }} />
                {s}
              </button>
            ))}
          </div>
        </div>
        <section className="inspector">
          <input
            type="search"
            aria-label="Find a page"
            placeholder="Find a page or path…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) choose(results[0])
              if (e.key === 'Escape') setQuery('')
            }}
          />
          {page && !q ? (
            <>
              <div className="selected-heading">
                <label>
                  {nodes[focus].group} · {page.state}
                </label>
                <button aria-label="Clear selection" onClick={() => choose(-1)}>
                  <X size={15} />
                </button>
              </div>
              <h2>{page.title}</h2>
              <p>{summaries[page.file]}</p>
              <a className="open-doc" href={page.url}>
                Read full page <ArrowUpRight size={15} />
              </a>
              {notes.length > 0 && (
                <details className="graph-notes">
                  <summary>Private notes · {notes.length}</summary>
                  {notes.map((n) => (
                    <div key={n.id}>
                      <small>
                        {n.topic} · {n.status}
                      </small>
                      <p>{n.finding}</p>
                    </div>
                  ))}
                  <a href="/knowledge/">Open Knowledge →</a>
                </details>
              )}
              <div className="switch">
                {['Incoming', 'Outgoing'].map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={direction === i}
                    onClick={() => setDirection(i)}
                  >
                    {i ? <Out size={14} /> : <ArrowDownLeft size={14} />}
                    {s} {related[i].length}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <label>
                {q ? results.length + ' matches' : 'Most connected'}
              </label>
              {!q && (
                <p>
                  Select a page to explore its links, or filter by area below
                  the graph.
                </p>
              )}
            </>
          )}
          <div className="graph-items">
            {results.map((i) => (
              <button key={i} onClick={() => choose(i)} title={catalog[i].file}>
                <i style={{ background: palette[nodes[i].group] }} />
                <span>{catalog[i].title}</span>
                {focus < 0 && <small>{nodes[i].degree}</small>}
              </button>
            ))}
            {!results.length && <p>No pages found.</p>}
          </div>
        </section>
      </div>
    </main>
  )
}
