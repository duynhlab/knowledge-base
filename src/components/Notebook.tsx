import { useState, useEffect } from 'react'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Boxes,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  Clock3,
  Database,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  Layers,
  LockKeyhole,
  Network,
  NotebookText,
  Route,
  Search,
  ShieldCheck,
  TriangleAlert,
  X,
  Copy,
  ArrowDownWideNarrow,
} from 'lucide-react'
import {
  useNotebook,
  type ProjectData,
  type Change,
  type Note,
  type Evidence,
} from './useNotebook'
import catalog from '../../.generated/nav.json'
import '../memory.css'
const docs = new Map(catalog.map((p) => [p.file, p]))
const domains: Record<string, [string, typeof Boxes, string]> = {
  platform: ['Platform', Boxes, '#0b917f'],
  observability: ['Observability', Activity, '#9b61c3'],
  postgresql: ['PostgreSQL', Database, '#3081cd'],
  clickhouse: ['ClickHouse', Database, '#3081cd'],
  valkey: ['Valkey', Database, '#3081cd'],
  databases: ['Databases', Database, '#3081cd'],
  networking: ['Networking', Route, '#0b917f'],
  services: ['Services', Route, '#6266cc'],
  decisions: ['Decisions', GitBranch, '#db7448'],
  runbooks: ['Runbooks', Activity, '#9b61c3'],
  security: ['Security', ShieldCheck, '#b07118'],
  project: ['Project', FolderGit2, '#7788aa'],
}
function domain(target: string): [string, typeof Boxes, string] {
  const key = docs.get(target)?.section || 'project'
  return (
    domains[key] || [
      key.slice(0, 1).toUpperCase() + key.slice(1),
      BookOpen,
      '#0d9488',
    ]
  )
}
const names: Record<string, string> = {
  keda: 'KEDA',
  grafana: 'Grafana',
  postgresql: 'PostgreSQL',
  wal: 'WAL',
  api: 'API',
  mvcc: 'MVCC',
  envoy: 'Envoy',
  gitops: 'GitOps',
  clickhouse: 'ClickHouse',
  hpa: 'HPA',
  tls: 'TLS',
  kubernetes: 'Kubernetes',
  gateway: 'Gateway',
  oidc: 'OIDC',
  slo: 'SLO',
  flux: 'Flux',
  dns: 'DNS',
  grpc: 'gRPC',
  jwt: 'JWT',
  cnpg: 'CNPG',
  pitr: 'PITR',
  redis: 'Redis',
  opa: 'OPA',
  adr: 'ADR',
  http: 'HTTP',
  http2: 'HTTP/2',
  mtls: 'mTLS',
  keycloak: 'Keycloak',
}
function title(topic: string) {
  return topic
    .replace(/^reference-/, '')
    .split('-')
    .map((w, i) =>
      Object.hasOwn(names, w)
        ? names[w]
        : i === 0
          ? w.charAt(0).toUpperCase() + w.slice(1)
          : w,
    )
    .join(' ')
}
function tags(note: Evidence) {
  const tags = note.topic
    .split('-')
    .filter((w) => Object.hasOwn(names, w) && w !== 'gateway')
    .map((w) => names[w])
  const kind = note.target.includes('/runbooks/')
    ? 'Runbook'
    : note.target.includes('/decisions/')
      ? 'Decision'
      : note.target === 'project'
        ? 'Project note'
        : 'Guide'
  return [...new Set([...tags.slice(0, 2), kind])]
}
const statuses: Record<string, [string, typeof Check, string]> = {
  pending: ['Pending', Clock3, 'gold'],
  approved: ['Approved', CircleCheck, 'green'],
  'review-due': ['Review due', Clock3, 'gold'],
  'source-changed': ['Source changed', TriangleAlert, 'red'],
  superseded: ['Superseded', GitBranch, 'violet'],
  rejected: ['Rejected', X, 'red'],
}
const date = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
function stamp(at: number) {
  const d = new Date(at)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function Badge({ state }: { state: string }) {
  const [name, Icon, color] = statuses[state] ?? [state, CircleDashed, 'gray']
  return (
    <span className={'state-badge ' + color}>
      <Icon size={13} />
      {name}
    </span>
  )
}
function Source({ target }: { target: string }) {
  const doc = docs.get(target)
  if (!doc)
    return (
      <span className="source-text">
        <FolderGit2 size={14} />
        Project note
      </span>
    )
  return (
    <>
      <a title={target} className="source-text" href={doc.url}>
        <FileText size={14} />
        <span>{doc.title}</span>
      </a>
      <a
        className="map-link"
        href={'/graph/?file=' + encodeURIComponent(target)}
      >
        <Network size={14} /> Local graph
      </a>
    </>
  )
}
function Facts({ note }: { note: Evidence }) {
  const [copied, set] = useState(false)
  return (
    <dl className="facts">
      {note.evidence && (
        <>
          <dt>Evidence</dt>
          <dd>
            {note.evidence === 'source-paragraph'
              ? 'Exact paragraph in the linked guide.'
              : note.evidence}
          </dd>
        </>
      )}
      {note.nextCheck && (
        <>
          <dt>Next check</dt>
          <dd>{note.nextCheck}</dd>
        </>
      )}
      <dt>Topic</dt>
      <dd>{note.topic}</dd>
      <dt>Record</dt>
      <dd>
        <button
          title="Copy record ID"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(note.id)
              set(true)
              setTimeout(() => set(false), 1500)
            } catch {}
          }}
        >
          {note.id}
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </dd>
    </dl>
  )
}
function TopicCard({ note, compare }: { note: Note; compare: boolean }) {
  const [open, set] = useState(false)
  const [area, Icon, color] = domain(note.target)
  return (
    <section className="lesson">
      <div className="topic-meta">
        <span className="area">
          <Icon color={color} size={15} />
          {area}
        </span>
        <span>·</span>
        <time>{date(note.created)}</time>
        <Badge state={note.status} />
      </div>
      <h2>{title(note.topic)}</h2>
      <p>{note.finding}</p>
      <div className="taglist">
        {tags(note).map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
        {note.origin === 'source-excerpt' && <span>Source excerpt</span>}
        {compare && <span className="compare">Compare findings</span>}
      </div>
      <div className="lesson-foot">
        <Source target={note.target} />
        <a
          className="history-link"
          href="/timeline/"
          aria-label={'History of ' + note.topic}
          title="Topic history"
          onClick={() => {
            try {
              sessionStorage.setItem('kb.history', note.id)
            } catch {}
          }}
        >
          <History size={15} />
        </a>
        <button aria-expanded={open} onClick={() => set(!open)}>
          Details <ChevronDown size={14} />
        </button>
      </div>
      {open && <Facts note={note} />}
    </section>
  )
}
function explain(e: Change) {
  if (e.state === 'approved')
    return e.excerpt
      ? 'Auto-approved after an exact match with the source guide.'
      : e.replaced
        ? 'Approved in local review, replacing an earlier finding.'
        : 'Approved in local review.'
  if (e.state === 'superseded')
    return 'A newer finding replaced this record during review.'
  if (e.state === 'rejected')
    return 'Removed from active memory during local review.'
  return e.finding || 'A new finding was submitted for review.'
}
function EventRow({ item: e }: { item: Change }) {
  const [open, toggle] = useState(false)
  const [, Icon, color] = statuses[e.state] ?? ['', NotebookText, 'gray']
  const label =
    e.state === 'pending'
      ? 'Captured'
      : e.state === 'approved'
        ? e.excerpt
          ? 'Verified excerpt'
          : 'Reviewed'
        : statuses[e.state]?.[0]
  return (
    <div className="event">
      <time>
        {new Date(e.at).toLocaleTimeString('en-GB', { hour12: false })}
      </time>
      <span className={'event-icon ' + color}>
        <Icon size={15} />
      </span>
      <section>
        <div className="event-heading">
          <b>{title(e.topic)}</b>
          <Badge state={e.state} />
        </div>
        <p>{explain(e)}</p>
        <div className="lesson-foot">
          <Source target={e.target} />
          <button aria-expanded={open} onClick={() => toggle(!open)}>
            {label} <ChevronDown size={14} />
          </button>
        </div>
        {open && (
          <div>
            {e.finding && e.state !== 'pending' && <p>{e.finding}</p>}
            <Facts note={e} />
            {e.replaced && e.state === 'approved' && (
              <small>Earlier record · {e.replaced}</small>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
function Workspace({
  data,
  timeline,
  change,
}: {
  data: ProjectData
  timeline: boolean
  change: (id: string) => void
}) {
  const [q, search] = useState(''),
    [area, setArea] = useState(''),
    [status, setStatus] = useState(''),
    [tag, setTag] = useState('')
  const [order, sort] = useState('new'),
    [day, selectDay] = useState(''),
    [topic, setTopic] = useState('')
  useEffect(() => {
    if (timeline)
      try {
        const id = sessionStorage.getItem('kb.history')
        const found = data.history.find((e) => e.id === id)
        if (found) setTopic(found.topic)
        sessionStorage.removeItem('kb.history')
      } catch {}
  }, [timeline, data.projectId])
  const all = data.groups.flatMap((g) => g.items)
  const rows = timeline ? data.history : all
  const areas = new Map(
    rows.map((r) => [domain(r.target)[0], domain(r.target)]),
  )
  const states = timeline
    ? ['pending', 'approved', 'superseded', 'rejected']
    : ['pending', 'approved', 'review-due', 'source-changed']
  const stateOf = (item: Note | Change) =>
    'status' in item ? item.status : item.state
  const keyword = q.trim().toLowerCase()
  const matches = (r: Change | Note) =>
    (!status || status === stateOf(r)) &&
    (!area || area === domain(r.target)[0]) &&
    (!tag || tags(r).includes(tag)) &&
    (!topic || topic === r.topic) &&
    (!day || stamp('at' in r ? r.at : r.created) === day) &&
    [
      r.topic,
      title(r.topic),
      r.finding,
      r.target,
      r.evidence,
      r.nextCheck,
      stateOf(r),
      domain(r.target)[0],
      ...tags(r),
    ]
      .join(' ')
      .toLowerCase()
      .includes(keyword)
  const notes = all
    .filter(matches)
    .sort((a, b) =>
      order === 'topic'
        ? a.topic.localeCompare(b.topic)
        : order === 'area'
          ? domain(a.target)[0].localeCompare(domain(b.target)[0]) ||
            b.created - a.created
          : (b.created - a.created) * (order === 'old' ? -1 : 1),
    )
  const events = data.history.filter(matches)
  if (order === 'old') events.reverse()
  const count = timeline ? events.length : notes.length
  const filters = !!(keyword || area || tag || status || topic || day)
  const clear = () => {
    search('')
    setTag('')
    setArea('')
    setStatus('')
    selectDay('')
    setTopic('')
  }
  const tagset = [...new Set(rows.flatMap(tags))].sort()
  return (
    <>
      <div className="memory-head">
        <div>
          <div className="privacy">
            <LockKeyhole size={12} />
            Private · Local memory
          </div>
          <h1>{timeline ? 'Timeline' : 'Knowledge'}</h1>
        </div>
        <div className="memory-actions">
          <div className="project-select">
            <FolderGit2 size={15} />
            <select
              value={data.projectId}
              aria-label="Project"
              onChange={(e) => change(e.target.value)}
            >
              {data.projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                  {data.projects.filter((t) => t.name === p.name).length > 1
                    ? ' · ' + p.id.slice(0, 5)
                    : ''}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
          <a href={timeline ? '/knowledge/' : '/timeline/'}>
            {timeline ? <BookOpen size={15} /> : <History size={15} />}
            {timeline ? 'Knowledge' : 'Timeline'}
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
      <div className="workspace">
        <div className="facets">
          <h3>{timeline ? 'Event status' : 'Note status'}</h3>
          <button aria-pressed={!status} onClick={() => setStatus('')}>
            <Layers size={15} />
            {timeline ? 'All events' : 'All notes'}
            <small>{rows.length}</small>
          </button>
          {states.map((s) => {
            const [name, Icon, color] = statuses[s]
            const n = rows.filter((r) => stateOf(r) === s).length
            return (
              <button
                key={s}
                aria-pressed={status === s}
                onClick={() => setStatus(status === s ? '' : s)}
              >
                <Icon size={15} className={color} />
                {name}
                <small>{n}</small>
              </button>
            )
          })}
          {!!areas.size && (
            <>
              <h3>Domains</h3>
              {[...areas.values()]
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([label, Icon, color]) => (
                  <button
                    key={label}
                    aria-pressed={area === label}
                    onClick={() => setArea(area === label ? '' : label)}
                  >
                    <Icon size={15} color={color} />
                    {label}
                    <small>
                      {rows.filter((e) => domain(e.target)[0] === label).length}
                    </small>
                  </button>
                ))}
            </>
          )}
          {tagset.length > 0 && (
            <>
              <h3>Tags</h3>
              <div className="taglist">
                {tagset.map((t) => (
                  <button
                    aria-pressed={tag === t}
                    key={t}
                    onClick={() => setTag(t === tag ? '' : t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="stream">
          <div className="memory-controls">
            <div className="memory-search">
              <Search size={16} />
              <input
                type="search"
                value={q}
                placeholder={
                  timeline
                    ? 'Search history…'
                    : 'Search notes, evidence or sources…'
                }
                aria-label="Filter notes"
                onChange={(e) => search(e.target.value)}
              />
            </div>
            {timeline && (
              <div className="date-filter">
                <CalendarDays size={15} />
                {!day && <span>Any date</span>}
                <input
                  type="date"
                  value={day}
                  aria-label="Filter by date"
                  onChange={(e) => selectDay(e.target.value)}
                />
              </div>
            )}
            <div className="sort">
              <ArrowDownWideNarrow size={15} />
              <select
                aria-label="Sort"
                value={order}
                onChange={(e) => sort(e.target.value)}
              >
                <option value="new">Newest first</option>
                <option value="old">Oldest first</option>
                {!timeline && (
                  <>
                    <option value="area">By domain</option>
                    <option value="topic">By topic</option>
                  </>
                )}
              </select>
            </div>
          </div>
          <div className="memory-summary">
            <span>
              {count}{' '}
              {timeline
                ? count === 1
                  ? 'event'
                  : 'events'
                : count === 1
                  ? 'note'
                  : 'notes'}
            </span>
            {[
              status && statuses[status][0],
              area,
              tag,
              topic && title(topic),
              day,
            ].map(
              (a, i) =>
                a && (
                  <button
                    key={i}
                    onClick={() =>
                      [setStatus, setArea, setTag, setTopic, selectDay][i]('')
                    }
                  >
                    {a}
                    <X size={12} />
                  </button>
                ),
            )}
            {filters ? (
              <button onClick={clear}>Clear filters</button>
            ) : (
              <span className="local-client">
                <i />
                {data.client === 'both'
                  ? 'Codex & Claude Code'
                  : data.client === 'codex'
                    ? 'Codex'
                    : 'Claude Code'}
              </span>
            )}
          </div>
          {!timeline && data.summary && !filters && (
            <details className="digest">
              <summary>
                AI digest · unverified · {data.summary.ids.length} notes
              </summary>
              <p>{data.summary.summary}</p>
              <p>Verify · {data.summary.verify}</p>
              {data.summary.ids.map((id) => (
                <small key={id}>{id}</small>
              ))}
            </details>
          )}
          {timeline
            ? events.map((e, i) => (
                <div key={e.seq}>
                  {(!i || date(events[i - 1].at) !== date(e.at)) && (
                    <h2 className="day">
                      <CalendarDays size={15} />
                      {date(e.at)}
                    </h2>
                  )}
                  <EventRow item={e} />
                </div>
              ))
            : notes.map((n, i) => (
                <div key={n.id}>
                  {order === 'area' &&
                    (!i ||
                      domain(notes[i - 1].target)[0] !==
                        domain(n.target)[0]) && (
                      <h2 className="day">{domain(n.target)[0]}</h2>
                    )}
                  <TopicCard
                    note={n}
                    compare={data.groups.some(
                      (g) => g.topic === n.topic && g.action === 'compare',
                    )}
                  />
                </div>
              ))}
          {!count && (
            <div className="empty-memory">
              <NotebookText size={28} />
              <h2>{filters ? 'No matches' : 'No notes yet'}</h2>
              <p>
                {filters
                  ? 'Try a different search or clear the filters.'
                  : 'New findings will appear here after a connected task.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
export function Notebook({ timeline = false }: { timeline?: boolean }) {
  const { data, disabled, error, change } = useNotebook()
  return (
    <main className="notebook">
      {data ? (
        <Workspace key={data.projectId} {...{ data, timeline, change }} />
      ) : (
        <div className="setup-box">
          <div className="privacy">
            <LockKeyhole size={13} />
            Private · Local memory
          </div>
          <h1>{timeline ? 'Timeline' : 'Knowledge'}</h1>
          {!import.meta.env.DEV ? (
            <p>
              Private notes are only available in the local development server.
              Run <code>npm run dev</code> on your machine.
            </p>
          ) : error ? (
            <p>
              Cannot load project memory. Open the local Vite address and run{' '}
              <code>npm run doctor</code>.
            </p>
          ) : disabled ? (
            <>
              <h2>Connect your coding assistant</h2>
              <p>
                Choose a trusted project and run one command from the
                knowledge-base folder.
              </p>
              <pre>
                npm run setup -- ../homelab codex{'\n'}npm run setup --
                ../homelab claude
              </pre>
              <p>
                Replace ../homelab with your project folder. Restart the client
                there and review hook and MCP permissions.
              </p>
            </>
          ) : (
            <p>Checking project…</p>
          )}
        </div>
      )}
    </main>
  )
}
