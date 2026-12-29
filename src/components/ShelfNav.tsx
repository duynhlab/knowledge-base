import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  CircleCheck,
  ChevronRight,
  PanelLeft,
  X,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react'
import shelves from '../../.generated/navigation.json'
import catalog from '../../.generated/nav.json'
import { allowed, type Entry } from '../search'
const number = (n: number) => String(n).padStart(2, '0')
type Item = { url: string; file: string; label: string }
type Page = (typeof catalog)[number]
type Group = {
  key: string
  name: string
  numbered?: boolean
  lead?: Item
  items: Item[]
}
type Section = {
  key: string
  name: string
  count: number
  overview?: Item
  groups: Group[]
  related: { label: string; url: string }[]
}
// A guide domain may hold one section per technology.
type Topic = Section & { parts?: Section[] }
type Shelf = {
  key: string
  name: string
  url: string
  numbered: boolean
  // Guides that sit beside the topics, listed below them.
  pages?: Item[]
  topics: Topic[]
}
const all = shelves as Shelf[]
const supporting = new Set(['review-notes', 'audits', 'maintainers'])
const itemsOf = (group: Group) =>
  group.lead ? [group.lead, ...group.items] : group.items

// Search the same names the reader sees. The catalog keeps canonical titles.
const labels = new Map<string, string>()
const contributors: { name: string; items: Item[] }[] = []
for (const topic of all.find((s) => s.key === 'guides')!.topics) {
  for (const section of [topic, ...(topic.parts ?? [])]) {
    if (section.overview) labels.set(section.overview.file, section.name)
    const notes = []
    for (const group of section.groups) {
      for (const item of itemsOf(group)) labels.set(item.file, item.label)
      if (supporting.has(group.key)) notes.push(...itemsOf(group))
    }
    if (notes.length) contributors.push({ name: section.name, items: notes })
  }
}

// Graph labels and search results follow the same short titles as the menu.
export function navigationLabel(page: Page) {
  return labels.get(page.file) || page.title
}

function revealCurrent(panel: Element | null) {
  const selected = panel?.querySelector('[aria-current="page"]')
  if (!panel || !selected) return
  const bounds = panel.getBoundingClientRect()
  const link = selected.getBoundingClientRect()
  if (link.top < bounds.top || link.bottom > bounds.bottom - 12)
    panel.scrollTop += link.top - bounds.top - bounds.height / 2
}
// The shelf, topic and group a page sits in, and its place in a numbered
// group. A page outside every shelf (a template) reads as a guide.
export function locate(p: Page) {
  const shelf = all.find((s) => s.key === p.shelf) ?? all[0]
  const index = shelf.topics.findIndex((t) => t.key === p.topic)
  const topic = shelf.topics[index]
  const part = topic?.parts?.find((x) => x.key === p.part)
  // The section the page is listed in: the technology, else the topic.
  const home: Section | undefined = part ?? topic
  const group = home?.groups.find(
    (g) => g.lead?.file === p.file || g.items.some((x) => x.file === p.file),
  )
  const pos = group?.numbered
    ? group.items.findIndex((x) => x.file === p.file)
    : -1
  const beside = shelf.pages?.find((x) => x.file === p.file)
  return { shelf, index, topic, part, home, group, pos, beside }
}
export function ShelfSidebar({ page, read }: { page: Page; read: string[] }) {
  const { shelf, index, part, beside, group: activeGroup } = locate(page)
  const [opened, setOpened] = useState(index)
  const [openPart, setOpenPart] = useState(part?.key ?? '')
  const [filter, setFilter] = useState('')
  // ?verified=no or yes lists the pages of every shelf by their check
  // against the platform.
  const [verified, setVerified] = useState<'no' | 'yes'>()
  const mobile = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const asked = new URLSearchParams(location.search)
    const query = asked.get('q')
    const state = asked.get('verified')
    if (state === 'no' || state === 'yes') setVerified(state)
    if (query) setFilter(query)
    if (query || state === 'no' || state === 'yes') {
      if (matchMedia('(max-width:760px)').matches) mobile.current?.showModal()
    }
    revealCurrent(document.querySelector('.side'))
    if (mobile.current?.open) revealCurrent(mobile.current)
  }, [page.file])
  function entry(x: Item, i?: number) {
    return (
      <a
        key={x.file}
        href={x.url}
        className={x.file === page.file ? 'selected' : ''}
        title={x.label}
        aria-current={x.file === page.file ? 'page' : undefined}
      >
        {i !== undefined && <b>{number(i + 1)}</b>}
        <span>{x.label}</span>
        {i !== undefined && read.includes(x.file) && (
          <Check aria-label="Read" className="read-check" size={14} />
        )}
      </a>
    )
  }
  function lessons(g: Group) {
    const count = g.items.filter((x) => read.includes(x.file)).length
    return (
      <div key={g.key} className="navgroup" data-track={g.key}>
        {g.lead && entry(g.lead)}
        <div className="chapter-line">
          <label>{g.name}</label>
          <span>
            {count} / {g.items.length} read
          </span>
        </div>
        <progress
          aria-label={g.name + ' reading progress'}
          max={g.items.length}
          value={count}
        />
        {g.items.map((x, i) => entry(x, i))}
      </div>
    )
  }

  function references(groups: Group[]) {
    if (!groups.length) return null
    const count = groups.reduce((sum, g) => sum + itemsOf(g).length, 0)
    const compact = count <= 5 || groups.length === 1
    return (
      <details
        className="resources"
        open={groups.some((g) => g === activeGroup)}
      >
        <summary>
          Reference <small className="nav-count">{count} {count === 1 ? 'page' : 'pages'}</small>
        </summary>
        {groups.map((g) => {
          const items = itemsOf(g)
          if (compact || items.length === 1) return items.map((x) => entry(x))
          return (
            <details
              key={g.key}
              className="resources"
              open={activeGroup === g}
              onToggle={(event) => {
                const row = event.currentTarget
                if (!row.open) return
                for (const other of row.parentElement!.querySelectorAll<HTMLDetailsElement>(
                  ':scope > details[open]',
                )) {
                  if (other !== row) other.open = false
                }
              }}
            >
              <summary>
                {g.name}
                <small className="nav-count">{items.length}</small>
              </summary>
              {items.map((x) => entry(x))}
            </details>
          )
        })}
      </details>
    )
  }

  function groups({ groups }: Section) {
    if (shelf.key !== 'guides')
      return groups.map((g) => (
        <div key={g.key} className="navgroup">
          <label>
            {g.name} · {itemsOf(g).length}
          </label>
          {itemsOf(g).map((x) => entry(x))}
        </div>
      ))
    const resources = groups.filter(
      (g) => !g.numbered && !supporting.has(g.key),
    )
    const labs = groups.find((g) => g.key === 'labs')
    return (
      <>
        {groups.filter((g) => g.numbered && g !== labs).map(lessons)}
        {references(resources)}
        {labs && lessons(labs)}
      </>
    )
  }
  const query = filter.trim().toLowerCase()
  const found =
    query || verified
      ? catalog.filter((p) => {
          const matches = verified
            ? allowed(p as Entry, { verified, scope: 'all' })
            : p.shelf === shelf.key
          return (
            matches &&
            [p.file, p.title, navigationLabel(p)].some((value) =>
              value.toLowerCase().includes(query),
            )
          )
        })
      : []
  const panel = (
    <>
      <a className="kbintro" href={shelf.url}>
        {shelf.name}
      </a>
      <input
        type="search"
        aria-label={'Filter ' + shelf.name.toLowerCase()}
        placeholder={
          shelf.key === 'runbooks'
            ? 'Filter by alert name'
            : shelf.key === 'decisions'
              ? 'Filter by number or title'
              : 'Filter modules'
        }
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {filter.trim() || verified ? (
        <>
          <small>
            {found.length}{' '}
            {verified === 'no'
              ? 'not yet checked against the platform'
              : verified
                ? 'checked against the platform'
                : 'matches'}
            {verified && (
              <>
                {' · '}
                <a href={page.url}>Show all</a>
              </>
            )}
          </small>
          {!found.length && (
            <button
              className="other-shelves"
              onClick={() => {
                mobile.current?.close()
                document.dispatchEvent(
                  new CustomEvent('search-library', { detail: filter.trim() }),
                )
              }}
            >
              Search all documents →
            </button>
          )}
          <div className="sub">
            {found.map((p) => entry({ ...p, label: navigationLabel(p) }))}
          </div>
        </>
      ) : (
        shelf.topics.map((topic, i) => (
          <section key={topic.key}>
            <button
              className={shelf.numbered ? 'mod' : 'mod group'}
              aria-expanded={opened === i}
              onClick={() => setOpened(opened === i ? -1 : i)}
            >
              {shelf.numbered && <span>{number(i + 1)}</span>}
              {topic.name}
              {!shelf.numbered && <span>{topic.count}</span>}
              <ChevronRight size={15} />
            </button>
            {opened === i && (
              <div className="sub">
                {topic.overview && entry(topic.overview)}
                {groups(topic)}
                {topic.parts?.map((x) => (
                  <div key={x.key} className="navpart">
                    <button
                      aria-expanded={openPart === x.key}
                      onClick={() =>
                        setOpenPart(openPart === x.key ? '' : x.key)
                      }
                    >
                      {x.name}
                      <span className="nav-count">{x.count} pages</span>
                      <ChevronRight size={14} />
                    </button>
                    {openPart === x.key && (
                      <>
                        {x.overview && entry(x.overview)}
                        {groups(x)}
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        ))
      )}
      {!query && !verified && shelf.key === 'guides' && (
        <div className="sub contributor-links">
          <details
            className="resources"
            open={!!beside || supporting.has(activeGroup?.key ?? '')}
          >
            <summary>For contributors</summary>
            {shelf.pages?.map((x) => entry(x))}
            {contributors.map(({ name, items }) => (
              <div key={name}>
                <label>{name}</label>
                {items.map((x) => entry(x))}
              </div>
            ))}
          </details>
        </div>
      )}
    </>
  )
  return (
    <>
      <aside className="side" data-shelf={shelf.key}>
        {panel}
      </aside>
      <button
        className="mobileMenu"
        onClick={() => {
          mobile.current?.showModal()
          revealCurrent(mobile.current)
        }}
      >
        <PanelLeft size={15} /> Browse {shelf.name.toLowerCase()}
      </button>
      <dialog
        className="drawer"
        ref={mobile}
        onClick={(e) => {
          if (e.target === mobile.current) mobile.current.close()
        }}
      >
        <section>
          <button
            className="dismiss"
            aria-label="Close menu"
            onClick={() => mobile.current?.close()}
          >
            <X size={16} />
          </button>
          {panel}
        </section>
      </dialog>
    </>
  )
}
export function Breadcrumb({ page }: { page: Page }) {
  const { shelf, topic, part, group, beside } = locate(page)
  const overview = topic?.overview
  return (
    <div className="crumb">
      <a href={shelf.url}>{shelf.name}</a>
      {topic && (
        <>
          {' / '}
          {overview && overview.file !== page.file ? (
            <a href={overview.url}>{topic.name}</a>
          ) : (
            topic.name
          )}
        </>
      )}
      {part && (
        <>
          {' / '}
          {part.overview && part.overview.file !== page.file ? (
            <a href={part.overview.url}>{part.name}</a>
          ) : (
            part.name
          )}
        </>
      )}
      {group && !group.numbered && ' / ' + group.name}
      {beside && ' / ' + beside.label}
    </div>
  )
}
export function ChapterInfo({
  page,
  done,
  mark,
  children,
}: {
  children: ReactNode
  page: Page
  done: boolean
  mark: (done: boolean) => void
}) {
  const { group, pos } = locate(page)
  if (!group || pos < 0) return children
  return (
    <div className="chapter-meta">
      <label>
        {group.key === 'labs' ? 'Lab' : 'Chapter'} {number(pos + 1)} / {number(group.items.length)}
      </label>
      {children}
      <button
        aria-pressed={done}
        onClick={() => mark(!done)}
        title={done ? 'Mark as unread' : 'Mark as read'}
      >
        <CircleCheck size={15} />
        {done ? 'Read' : 'Mark as read'}
      </button>
    </div>
  )
}
export function Pager({ page }: { page: Page }) {
  const { home, pos } = locate(page)
  if (!home?.overview) return null
  const opening = home.overview.file === page.file
  if (!opening && pos < 0) return null
  // The pager joins both tracks, while the sidebar counts each independently.
  const lessons = home.groups.flatMap((g) => (g.numbered ? g.items : []))
  if (!lessons.length) return null
  const list = [home.overview, ...lessons]
  const at = list.findIndex((item) => item.file === page.file)
  if (at < 0) return null
  const prev = list[at - 1]
  const next = list[at + 1]
  return (
    <div className="pager">
      {prev && (
        <a href={prev.url}>
          <small>
            <ArrowLeft size={13} /> Previous
          </small>
          {prev.label}
        </a>
      )}
      {next && (
        <a href={next.url}>
          <small>
            Next <ArrowRight size={13} />
          </small>
          {next.label}
        </a>
      )}
    </div>
  )
}
// Where to go next from a page: the runbooks of a guide's topic, or the
// guides that explain a runbook's component.
export function Related({ page }: { page: Page }) {
  const { home: topic } = locate(page)
  if (!topic?.related.length) return null
  return (
    <div className="related">
      <label>
        {page.shelf === 'runbooks' ? 'Understand it' : 'Operate it'}
      </label>
      {topic.related.map((r) => (
        <a key={r.url} href={r.url}>
          {r.label}
        </a>
      ))}
    </div>
  )
}
