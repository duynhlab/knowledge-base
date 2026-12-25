import { useEffect, useRef, useState } from 'react'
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
  // Guides that sit beside the topics, listed above them.
  pages?: Item[]
  topics: Topic[]
}
const all = shelves as Shelf[]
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
  const { shelf, index, part } = locate(page)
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
    const selected = document.querySelector('.side .selected')
    if (selected && selected.getBoundingClientRect().bottom > innerHeight - 20)
      selected.scrollIntoView({ block: 'nearest' })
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
  function groups(section: Section) {
    return section.groups.map((g) => {
      const done = g.items.filter((c) => read.includes(c.file)).length
      return (
        <div key={g.key} className="navgroup">
          {g.numbered ? (
            <>
              <div className="chapter-line">
                <label>{g.name}</label>
                <span>
                  {done} / {g.items.length} read
                </span>
              </div>
              <progress
                aria-label={g.name + ' reading progress'}
                max={g.items.length}
                value={done}
              />
            </>
          ) : (
            <label>
              {g.name} · {g.items.length + (g.lead ? 1 : 0)}
            </label>
          )}
          {g.lead && entry(g.lead)}
          {g.items.map((x, n) => entry(x, g.numbered ? n : undefined))}
        </div>
      )
    })
  }
  const inShelf = catalog.filter((p) =>
    verified
      ? allowed(p as Entry, { verified, scope: 'all' })
      : p.shelf === shelf.key,
  )
  const found =
    filter.trim() || verified
      ? inShelf.filter((p) =>
          (p.file + ' ' + p.title)
            .toLowerCase()
            .includes(filter.trim().toLowerCase()),
        )
      : []
  const panel = (
    <>
      <a className="kbintro" href={shelf.url}>
        {shelf.name}
      </a>
      <input
        aria-label={'Filter ' + shelf.name.toLowerCase()}
        placeholder={
          shelf.key === 'runbooks'
            ? 'Filter by alert name'
            : shelf.key === 'decisions'
              ? 'Filter by number or title'
              : 'Filter by title or path'
        }
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {!filter.trim() && !verified && !!shelf.pages?.length && (
        <div className="sub">{shelf.pages.map((x) => entry(x))}</div>
      )}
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
          <div className="sub">
            {found.map((p) => entry({ ...p, label: p.title }))}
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
                      <span>{x.count}</span>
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
    </>
  )
  return (
    <>
      <aside className="side" data-shelf={shelf.key}>
        {panel}
      </aside>
      <button
        className="mobileMenu"
        onClick={() => mobile.current?.showModal()}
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
      {group && group.key !== 'more' && ' / ' + group.name}
      {beside && ' / ' + beside.label}
    </div>
  )
}
export function ChapterInfo({
  page,
  done,
  mark,
}: {
  page: Page
  done: boolean
  mark: (done: boolean) => void
}) {
  const { group, pos } = locate(page)
  if (!group || pos < 0) return null
  return (
    <div className="chapter-meta">
      <label>
        {group.name} · {number(pos + 1)} of {group.items.length}
      </label>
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
  const { home: topic, group, pos } = locate(page)
  const first = topic?.groups.find((g) => g.numbered)
  const opening = topic?.overview?.file === page.file && first
  if (!opening && (!group || pos < 0)) return null
  const list = opening ? first.items : group!.items
  const prev = opening ? undefined : pos === 0 ? topic!.overview : list[pos - 1]
  const next = opening ? list[0] : list[pos + 1]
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
