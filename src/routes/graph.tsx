import { createFileRoute } from '@tanstack/react-router'
import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  ArrowUpRight,
  Network,
  X,
  ArrowDownLeft,
  ArrowUpRight as Out,
} from 'lucide-react'
import catalog from '../../.generated/catalog.json'
import graph from '../../.generated/graph.json'
import { useNotebook } from '../components/useNotebook'
import { GraphTuning, useTuning } from '../components/GraphTuning'
import { GraphCanvas, palette } from '../components/GraphCanvas'
export const Route = createFileRoute('/graph')({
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
function Explorer() {
  const tuning = useTuning()
  const [focus, setFocus] = useState(-1),
    [hops, setHops] = useState(0)
  const [group, setGroup] = useState(''),
    [three, setThree] = useState(false),
    [query, setQuery] = useState('')
  const [direction, setDirection] = useState(0)
  const choose = useCallback((id: number) => {
    setQuery('')
    setGroup('')
    setFocus(id)
    setHops(id < 0 ? 0 : 1)
    setDirection(edges.some(([, b]) => b === id) ? 0 : 1)
    const u = new URL(location.href)
    if (id < 0) u.searchParams.delete('file')
    else u.searchParams.set('file', catalog[id].file)
    history.replaceState(history.state, '', u)
  }, [])
  useEffect(() => {
    const f = new URLSearchParams(location.search).get('file')
    if (f) choose(catalog.findIndex((p) => p.file === f))
  }, [choose])
  const subset = useMemo(() => {
    let reach = new Set([focus])
    for (let step = 0; step < hops; step++)
      for (const id of [...reach]) for (const n of adjacent[id]) reach.add(n)
    const ids = all.filter(
      (i) => (!hops || reach.has(i)) && (!group || nodes[i].group === group),
    )
    const show = new Set(ids)
    return { ids, edges: edges.filter(([a, b]) => show.has(a) && show.has(b)) }
  }, [focus, hops, group])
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
        </span>
        <GraphTuning {...tuning} />
        <div className="switch">
          {['2D', '3D'].map((s, i) => (
            <button
              key={s}
              aria-pressed={three === !!i}
              onClick={() => setThree(!!i)}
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
                onClick={() => setHops(i)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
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
                onClick={() => {
                  choose(-1)
                  setGroup(group === s ? '' : s)
                }}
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
              <p>{page.summary}</p>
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
