// One reading of a page for the site, search, the graph, llms.txt and MCP:
// frontmatter as written, and the fields derived from it kept apart.
import path from 'node:path/posix'
import Slugger from 'github-slugger'

// Frontmatter is one `key: value` per line; a value is plain text or a
// JSON string. homelab's docs check enforces the same shape.
export function frontmatter(source, file) {
  const meta = {}
  if (!source.startsWith('---\n')) return meta
  const end = source.indexOf('\n---\n', 3)
  if (end < 0) throw Error('Unclosed frontmatter in ' + file)
  for (const line of source.slice(4, end).split('\n')) {
    if (!line.trim()) continue
    const pair = line.match(/^([a-z][a-z0-9_]*):\s*(.*)$/)
    if (!pair) throw Error('Bad frontmatter line in ' + file + ': ' + line)
    meta[pair[1]] = pair[2].startsWith('"') ? JSON.parse(pair[2]) : pair[2]
  }
  return meta
}
// The Markdown after the frontmatter block.
export function body(source) {
  const end = source.startsWith('---\n') ? source.indexOf('\n---\n', 3) : -1
  return end < 0 ? source : source.slice(end + 5)
}
// The sets homelab's scripts/docs-statuscheck.py enforces, by page type.
const design = [
  'proposed',
  'researching',
  'provisional',
  'accepted',
  'implemented',
  'superseded',
  'withdrawn',
  'rejected',
  'deferred',
  'deprecated',
]
const sets = {
  adr: design,
  rfc: design,
  research: [...design, 'frozen'],
  runbook: ['active', 'inactive', 'inert', 'gated', 'not deployed'],
}
const other = ['active', 'archived', 'not deployed', 'as-executed']
const past = new Set([
  'archived',
  'superseded',
  'withdrawn',
  'rejected',
  'deprecated',
])
const pending = new Set(['proposed', 'deferred', 'not deployed'])
const names = { adr: 'ADR', rfc: 'RFC', 'how-to': 'How-to' }
const cap = (s) => s[0].toUpperCase() + s.slice(1)
// A status outside the set of its type stops the index: a guessed state
// would rank a retired page as current.
export function lifecycle(status = '', file = '', type = '') {
  if (!status || type === 'template' || /(^|\/)_template/i.test(file)) return ''
  const allowed = type
    ? sets[type] || other
    : [...design, ...sets.runbook, ...other, 'frozen']
  if (!allowed.includes(status))
    throw Error(
      `Unknown status "${status}" in ${file}; expected one of: ${allowed.join(', ')}`,
    )
  return status
}
// The targets a superseded or archived page names, as written.
export function successors(meta) {
  return [
    ...(meta.superseded_by || '').matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g),
  ].map((m) => ({ title: m[1], href: m[2] }))
}
export function classify(meta, file) {
  const state = lifecycle(meta.status, file, meta.type)
  const generated = /\.generated\.md$/.test(file)
  const hub = /(^|\/)README\.md$/i.test(file)
  const kind = meta.type
    ? names[meta.type] || cap(meta.type)
    : generated
      ? 'Generated'
      : hub
        ? 'Index'
        : 'Guide'
  return {
    kind,
    lifecycle: state,
    // Every level a page names, in the order written: one runbook can
    // cover a warning and a critical rule.
    severity: [
      ...new Set(
        (meta.severity || '').toLowerCase().match(/critical|warning|info/g),
      ),
    ],
    historical: past.has(state),
    current:
      !past.has(state) && !pending.has(state) && meta.type !== 'template',
    // The label older parts of the site read.
    state:
      meta.type === 'template'
        ? 'Template'
        : past.has(state) || pending.has(state)
          ? cap(state)
          : ['adr', 'rfc', 'research'].includes(meta.type) ||
              file.startsWith('docs/decisions/')
            ? 'Design record'
            : 'Guide',
  }
}
export const sentence = (value) => {
  const lead = value.replace(/\s+/g, ' ').trim()
  const first = lead.match(/^.{24,}?[.?!](?=\s|$)/)?.[0] || lead
  return first.length <= 200
    ? first
    : first.slice(0, 199).replace(/\s+\S*$/, '') + '…'
}
// Headings outside code fences, with the range of text each one owns.
// `ids` are the anchors the renderer gave the same headings, in order.
export function outline(text, ids = []) {
  const slugger = new Slugger()
  const sections = []
  let fence = ''
  let at = 0
  for (const line of text.split('\n')) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
    if (mark && !fence) fence = mark[0]
    else if (mark && mark[0] === fence) fence = ''
    const heading = !mark && !fence && line.match(/^(#{1,6}) +(.+?)\s*#*$/)
    if (heading)
      sections.push({
        id: slugger.slug(heading[2].replace(/[`*]/g, '')),
        title: heading[2],
        level: heading[1].length,
        start: at,
      })
    at += line.length + 1
  }
  if (ids.length === sections.length)
    sections.forEach((s, i) => (s.id = ids[i]))
  for (const [i, s] of sections.entries()) {
    const next = sections.findIndex((n, j) => j > i && n.level <= s.level)
    s.end = next < 0 ? text.length : sections[next].start
  }
  return sections
}
// Prose of a section: no fences, tables, lists, headings or HTML comments.
function prose(text) {
  const out = []
  let fence = false
  let block = []
  const flush = () => block.length && out.push(block.join(' ')) && (block = [])
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence
      flush()
    } else if (fence || /^\s*(\||#|>|[-*+] |\d+\. |$)/.test(line)) flush()
    else block.push(line.trim())
  }
  flush()
  return out
}
const plain = (value) =>
  value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]|(?<![a-z0-9])_|_(?![a-z0-9])/gi, '')
// summary, then for a page with a Meaning section its first sentence, the
// older `meaning` key, a combined "Meaning and impact", and last the first
// paragraph of the page.
export function summarize(meta, text, sections, title) {
  if (meta.summary) return { summary: meta.summary, from: 'summary' }
  const under = (name) => {
    const s = sections.find((x) => x.level === 2 && x.title === name)
    const lead =
      s && prose(text.slice(s.start, s.end)).find((p) => p.length > 32)
    return lead && sentence(plain(lead))
  }
  const tries = [
    ['Meaning', () => under('Meaning')],
    ['meaning', () => meta.meaning && sentence(plain(meta.meaning))],
    ['Meaning and impact', () => under('Meaning and impact')],
    [
      'first paragraph',
      () => {
        const lead = prose(text).find((p) => p.length > 32)
        return lead && sentence(plain(lead))
      },
    ],
  ]
  for (const [from, read] of tries) {
    const summary = read()
    if (summary) return { summary, from }
  }
  return { summary: title, from: 'title' }
}
export const readable = (file) =>
  cap(
    path
      .basename(file)
      .replace(/(\.generated)?\.md$/, '')
      .replaceAll(/[-_]/g, ' '),
  )
