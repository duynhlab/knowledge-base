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
import modules from '../../.generated/navigation.json'
import catalog from '../../.generated/catalog.json'
const number = (n: number) => String(n).padStart(2, '0')
type Item = { url: string; file: string; label: string }
type Page = (typeof catalog)[number]
const groupFor = (p: Page) =>
  p.file.includes('/runbooks/')
    ? 'Runbooks / ' +
      (p.file.split('/runbooks/')[1].split('/').length > 1
        ? p.file.split('/runbooks/')[1].split('/')[0]
        : p.section)
    : p.file.startsWith('docs/proposals/')
      ? 'Decisions / ' + p.file.split('/')[2].replace('README.md', 'Overview')
      : p.section
const groups = [...new Set(catalog.map(groupFor))].sort()
const sectionPages = new Map(
  groups.map((key) => [key, catalog.filter((p) => groupFor(p) === key)]),
)
function locate(p: Page) {
  const index = modules.findIndex((m) =>
    [m.overview, ...m.chapters, ...m.operations].some((a) => a.file === p.file),
  )
  const m = modules[index]
  const pos = m?.chapters.findIndex((a) => a.file === p.file) ?? -1
  return { index, m, pos }
}
export function GuideSidebar({ page, read }: { page: Page; read: string[] }) {
  const { index } = locate(page)
  const [reference, setRef] = useState(
    (index === -1 && page.section !== 'overview') ||
      page.file.includes('/runbooks/'),
  )
  const [opened, setOpened] = useState(index === -1 ? 0 : index)
  const [group, setGroup] = useState(groupFor(page))
  const [filter, setFilter] = useState('')
  const mobile = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const query = new URLSearchParams(location.search).get('q')
    if (query) {
      setRef(true)
      setFilter(query)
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
  const found = filter.trim()
    ? catalog.filter((p) =>
        (p.file + ' ' + p.title)
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
      )
    : []
  const panel = (
    <>
      <a className="kbintro" href="/guides/">
        Knowledge base
      </a>
      <div className="modes">
        <button aria-pressed={!reference} onClick={() => setRef(false)}>
          Modules
        </button>
        <button aria-pressed={reference} onClick={() => setRef(true)}>
          Reference
        </button>
      </div>
      {!reference ? (
        modules.map((mod, i) => (
          <section key={mod.name}>
            <button
              className="mod"
              aria-expanded={opened === i}
              onClick={() => setOpened(opened === i ? -1 : i)}
            >
              <span>{number(i + 1)}</span>
              {mod.name}
              <ChevronRight size={15} />
            </button>
            {opened === i && (
              <div className="sub">
                {entry(mod.overview)}
                <div className="chapter-line">
                  <label>Chapters</label>
                  <span>
                    {mod.chapters.filter((c) => read.includes(c.file)).length} /{' '}
                    {mod.chapters.length} read
                  </span>
                </div>
                <progress
                  aria-label={mod.name + ' reading progress'}
                  max={mod.chapters.length}
                  value={
                    mod.chapters.filter((c) => read.includes(c.file)).length
                  }
                />
                {mod.chapters.map((x, n) => entry(x, n))}
                {mod.operations.length > 0 && (
                  <>
                    <label>Operations</label>
                    {mod.operations.map((x) => entry(x))}
                  </>
                )}
              </div>
            )}
          </section>
        ))
      ) : (
        <>
          <input
            aria-label="Filter pages"
            placeholder="Filter by title or path"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filter.trim() ? (
            <>
              <small>{found.length} matches</small>
              {found.map((p) => entry({ ...p, label: p.title }))}
            </>
          ) : (
            groups.map((id) => (
              <section key={id}>
                <button
                  className="mod group"
                  aria-expanded={group === id}
                  onClick={() => setGroup(group === id ? '' : id)}
                >
                  {id.replaceAll('-', ' ')}
                  <span>{sectionPages.get(id)?.length}</span>
                  <ChevronRight size={15} />
                </button>
                {group === id && (
                  <div className="sub">
                    {sectionPages
                      .get(id)!
                      .map((p) => entry({ ...p, label: p.title }))}
                  </div>
                )}
              </section>
            ))
          )}
        </>
      )}
    </>
  )
  return (
    <>
      <aside className="side">{panel}</aside>
      <button
        className="mobileMenu"
        onClick={() => mobile.current?.showModal()}
      >
        <PanelLeft size={15} /> Browse guides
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
  const { m, pos } = locate(page)
  return (
    <div className="crumb">
      <a href="/guides/">Guides</a> /{' '}
      {m ? <a href={m.overview.url}>{m.name}</a> : groupFor(page)}
      {pos >= 0 && ' / Chapter ' + number(pos + 1)}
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
  const { m, pos, index } = locate(page)
  if (!m || pos < 0) return null
  return (
    <div className="chapter-meta">
      <label>
        Module {number(index + 1)} · Chapter {number(pos + 1)} of{' '}
        {m.chapters.length}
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
  const { m, pos } = locate(page)
  if (!m || (pos < 0 && m.overview.file !== page.file)) return null
  const prev = pos === 0 ? m.overview : m.chapters[pos - 1],
    next = m.chapters[pos + 1]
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
