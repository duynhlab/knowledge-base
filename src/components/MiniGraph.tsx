import { useEffect, useState } from 'react'
import { ArrowUpRight, BookOpen, Expand, Network, X } from 'lucide-react'
import { navigationLabel } from './ShelfNav'
import catalog from '../../.generated/nav.json'
import incoming from '../../.generated/incoming.json'
const lookup = new Map(catalog.map((p) => [p.file, p]))
const from = (file: string) =>
  (incoming as Record<string, string[]>)[file] ?? []
type Props = { file: string; links: string[] }
type Heading = { id: string; title: string; level: number }
function MiniGraph({ file, links }: Props) {
  const [hover, setHover] = useState('')
  const [mode, setMode] = useState('all')
  const source = from(file)
  const all = [...new Set([...source, ...links])]
  const view = mode === 'all' ? all : mode === 'in' ? source : links
  const url = '/graph/?file=' + encodeURIComponent(file)
  const count = (key: string) => from(key).length
  // One-hop sample, sorted by incoming references. The counters include all links.
  const nodes = [...view]
    .sort((a, b) => count(b) - count(a))
    .slice(0, 14)
    .map((key, i, list) => {
      // Reserve the top and bottom of the map for two linked titles.
      // Offset the remaining nodes so none land on a labelled point.
      const ring = list.length - 2
      const angle = (2 * Math.PI * (i - 2)) / Math.max(1, ring) +
        (ring > 0 && ring % 4 === 0 ? Math.PI / ring : 0)
      const label = navigationLabel(lookup.get(key)!).split(/ — | – /)[0]
      return {
        key,
        label: i < 2 ? (label.length > 29 ? label.slice(0, 27).trimEnd() + '…' : label) : '',
        x: i < 2 ? 120 : Math.round(120 + 98 * Math.cos(angle)),
        y: i < 2 ? (i === 0 ? 32 : 144) : Math.round(88 + 44 * Math.sin(angle)),
        size: (46 + Math.min(37, Math.round(Math.sqrt(count(key)) * 4.3))) / 10,
        color: source.includes(key)
          ? links.includes(key)
            ? '#836acb'
            : '#168975'
          : '#4594db',
      }
    })
  const selected = lookup.get(hover || file)
  return (
    <div className="mini">
      <div className="mini-title">
        <Network size={15} /> Local graph
        <a href={url} title="Expand graph" aria-label="Expand graph">
          <Expand size={14} />
        </a>
      </div>
      <div className="mini-map">
        <svg
          viewBox="0 0 240 176"
          role="group"
          aria-label="Pages linked to this document"
        >
          {nodes.map((n) => (
            <g key={n.key}>
              {nodes
                .filter((other) => from(n.key).includes(other.key))
                .map((other) => (
                  <line
                    key={other.key}
                    x1={other.x}
                    x2={n.x}
                    y1={other.y}
                    y2={n.y}
                    stroke="currentColor"
                    opacity={
                      hover === other.key || hover === n.key ? 0.48 : 0.115
                    }
                  />
                ))}
              <line
                x1={n.x}
                y1={n.y}
                x2="120"
                y2="88"
                stroke={n.color}
                strokeWidth={hover === n.key ? 2.3 : 1.1}
                opacity={hover && hover !== n.key ? 0.2 : 0.65}
              />
            </g>
          ))}
          {nodes.map((n) => {
            const p = lookup.get(n.key)!
            return (
              <a
                href={p.url}
                key={n.key}
                aria-label={p.title}
                onMouseEnter={() => setHover(n.key)}
                onMouseLeave={() => setHover('')}
                onFocus={() => setHover(n.key)}
                onBlur={() => setHover('')}
              >
                <title>{p.title}</title>
              {n.label && (
                <text x={n.x} y={n.y < 88 ? 15 : 168} textAnchor="middle">
                  {n.label}
                </text>
              )}
              <circle cx={n.x} cy={n.y} r={12} fill="transparent" />
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={n.size + (n.key === hover ? 2 : 0)}
                  fill={n.color}
                  stroke="var(--bg)"
                  strokeWidth="1.6"
                />
              </a>
            )
          })}
          <a href={url} aria-label="Open full graph">
            <circle
              cx="120"
              cy="88"
              r="21"
              fill="var(--accent)"
              opacity=".12"
            />
            <circle cx="120" cy="88" r="15" fill="var(--accent)" />
            <BookOpen x="112" y="80" size={16} color="var(--bg)" />
          </a>
        </svg>
        <div className="mini-caption" aria-live="polite">
          {selected?.title}
        </div>
      </div>
      <div className="mini-legend">
        {['in', 'out'].map((key, i) => (
          <button
            key={key}
            aria-pressed={mode === key}
            onClick={() => {
              setMode(mode === key ? 'all' : key)
              setHover('')
            }}
          >
            <i />
            {i ? links.length : source.length} {i ? 'outgoing' : 'incoming'}
          </button>
        ))}
      </div>
      <div className="mini-foot">
        <span>
          {view.length
            ? nodes.length + ' of ' + view.length + ' pages'
            : 'No links'}{' '}
        </span>
        <a href={url}>
          Explore <ArrowUpRight size={13} />
        </a>
      </div>
    </div>
  )
}
export function ReadingRail({
  headings,
  ...props
}: Props & { headings: Heading[] }) {
  const sections = headings.filter((h) => h.level === 2)
  const [active, setActive] = useState('')
  useEffect(() => {
    const items = headings
      .filter((h) => h.level === 2)
      .map((h) => document.getElementById(h.id))
      .filter((h): h is HTMLElement => !!h)
    const watch = () => {
      const current = items
        .filter((h) => h.getBoundingClientRect().top <= 115)
        .at(-1)
      setActive(current?.id || '')
    }
    watch()
    window.addEventListener('scroll', watch, { passive: true })
    return () => window.removeEventListener('scroll', watch)
  }, [headings])
  useEffect(() => {
    const box = document.querySelector('.toc-list'),
      link = box?.querySelector('[aria-current]')
    if (box && link) {
      const a = box.getBoundingClientRect(),
        b = link.getBoundingClientRect()
      if (b.top < a.top || b.bottom > a.bottom)
        box.scrollTop += b.top - a.top - 20
    }
  }, [active])
  return (
    <aside className="toc">
      {sections.length > 0 && (
        <>
          <label>On this page</label>
          <div className="toc-list">
            {sections.map((h) => (
              <a
                key={h.id}
                href={'#' + h.id}
                aria-current={h.id === active ? 'location' : undefined}
              >
                {h.title}
              </a>
            ))}
          </div>
        </>
      )}
      <MiniGraph {...props} />
    </aside>
  )
}
export function SmallGraph({ file, links }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div className="small-graph">
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <X size={14} /> : <Network size={14} />} Local graph
      </button>
      {open && <MiniGraph file={file} links={links} />}
    </div>
  )
}
