import { useEffect, useRef, useState, type RefObject } from 'react'
import Fuse from 'fuse.js'
import data from '../../.generated/nav.json'
import {
  search,
  expandIndex,
  allowed,
  label,
  terms,
  type Doc,
  type Entry,
  type Filter,
} from '../search'

const nav = data as Entry[]
const fuse = new Fuse(nav, {
  keys: ['title', 'file'],
  threshold: 0.34,
  ignoreLocation: true,
})
const values = (pick: (p: Entry) => string) =>
  [...new Set(nav.map(pick))].filter(Boolean).sort()
const filters: [keyof Filter, string, string[]][] = [
  ['type', 'Type', values((p) => p.type || p.kind.toLowerCase())],
  ['domain', 'Area', values((p) => p.section)],
  ['severity', 'Severity', ['critical', 'warning', 'info']],
  ['status', 'Status', values((p) => p.lifecycle)],
  // Offered once a page records a check against the platform.
  [
    'verified',
    'Checked',
    nav.some((p) => p.verified !== undefined) ? ['no', 'yes'] : [],
  ],
]
// The query words inside a line of text, marked.
function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const find = new RegExp(
    '(' +
      words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') +
      ')',
    'ig',
  )
  return (
    <>
      {text
        .split(find)
        .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </>
  )
}
export function SearchBox({
  dialog,
}: {
  dialog: RefObject<HTMLDialogElement | null>
}) {
  const [q, setQ] = useState('')
  useEffect(() => {
    const searchAll = (event: Event) => {
      setFilter({})
      setQ((event as CustomEvent<string>).detail)
      dialog.current?.showModal()
    }
    document.addEventListener('search-library', searchAll)
    return () => document.removeEventListener('search-library', searchAll)
  }, [dialog])
  const [filter, setFilter] = useState<Filter>({})
  const [body, setBody] = useState<Record<string, Doc>>({})
  // Summaries and metric names come with the first search.
  const [catalog, setCatalog] = useState(nav)
  const [picked, setPicked] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const query = q.trim()
  const words = query ? terms(query) : []
  const narrowed = filters.some(([key]) => filter[key])
  let hits = query
    ? search(catalog, query, filter, body)
    : narrowed
      ? catalog
          .filter((p) => allowed(p, filter))
          .sort((a, b) => a.title.localeCompare(b.title))
          .slice(0, 12)
      : []
  // Nothing matched as written: allow for a typo in a title.
  if (query && !hits.length)
    hits = fuse
      .search(query, { limit: 12 })
      .map((r) => r.item)
      .filter((p) => allowed(p, filter))
  // The highlighted row is kept by its file, so it survives the page text
  // arriving and reordering the list; a new query starts at the first row.
  const active = hits.find((p) => p.file === picked) ?? hits[0]
  const at = active ? hits.indexOf(active) : -1
  useEffect(() => setPicked(''), [query, filter])
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [active?.file])
  const load = () => {
    if (!Object.keys(body).length)
      fetch('/search.json')
        .then((r) => r.json())
        .then(expandIndex)
        .then(setBody)
        .catch(() => {})
    if (catalog === nav)
      fetch('/catalog.json')
        .then((r) => r.json())
        .then(setCatalog)
        .catch(() => {})
  }
  const row = (p: Entry) => 'hit-' + p.file
  return (
    <dialog
      ref={dialog}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close()
      }}
    >
      <section>
        <input
          role="combobox"
          aria-label="Search docs"
          aria-expanded={hits.length > 0}
          aria-controls="search-results"
          aria-activedescendant={active ? row(active) : undefined}
          aria-autocomplete="list"
          autoFocus
          placeholder="Search titles, alerts, metrics and text…"
          value={q}
          onFocus={load}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            // A key that confirms an input-method composition is not ours.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!hits.length) return
              const step = e.key === 'ArrowDown' ? 1 : -1
              setPicked(hits[(at + step + hits.length) % hits.length].file)
            } else if (e.key === 'Enter' && active) {
              e.preventDefault()
              location.href = active.url
            }
          }}
        />
        <div className="filters">
          {filters.map(([key, name, options]) =>
            options.length ? (
              <select
                key={key}
                aria-label={name}
                value={filter[key] || ''}
                onChange={(e) =>
                  setFilter({ ...filter, [key]: e.target.value || undefined })
                }
              >
                <option value="">{name}</option>
                {options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : null,
          )}
          <label>
            <input
              type="checkbox"
              checked={filter.scope === 'all'}
              onChange={(e) =>
                setFilter({
                  ...filter,
                  scope: e.target.checked ? 'all' : undefined,
                })
              }
            />
            History
          </label>
        </div>
        <div
          className="matches"
          id="search-results"
          role="listbox"
          aria-label="Results"
          ref={list}
        >
          {hits.map((p) => {
            const named = (
              p.title +
              ' ' +
              (p.summary || '') +
              ' ' +
              (p.metrics || '')
            ).toLowerCase()
            const deep = words.filter((w) => !named.includes(w))
            return (
              <a
                key={p.file}
                id={row(p)}
                role="option"
                aria-selected={p === active}
                href={p.url}
                onMouseMove={() => p !== active && setPicked(p.file)}
              >
                <Marked text={p.title} words={words} />
                <small>
                  {label(p)} · {p.file}
                </small>
                <small className="excerpt">
                  <Marked text={p.summary || ''} words={words} />
                  {deep.length > 0 && <> · in the text: {deep.join(', ')}</>}
                </small>
              </a>
            )
          })}
          {!hits.length && (
            <p>
              {query || narrowed
                ? 'No matches. Try another term, or tick History for archived and superseded pages.'
                : 'Try an alert name, a metric, Envoy Gateway or CNPG.'}
            </p>
          )}
        </div>
        <button onClick={() => dialog.current?.close()}>Close · Esc</button>
      </section>
    </dialog>
  )
}
