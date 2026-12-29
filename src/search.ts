// Ranking shared by the site's search box and the MCP server, so both
// answer from one rule. Nothing here names a page.
type Heading = { id: string; title: string }
// What search reads of a page beyond the catalog: its passages, the
// heading of each after the first, and descriptions hubs give it. Kept
// out of the catalog, which every page load downloads.
export type Doc = { parts: string[]; headings?: Heading[]; hints?: string[] }
export type Entry = {
  file: string
  url: string
  title: string
  section: string
  shelf?: string
  part?: string
  topic?: string
  summary?: string
  kind: string
  lifecycle: string
  severity: string[]
  historical: boolean
  current: boolean
  metrics?: string
  type?: string
  state: string
  // Only on a page that carries the key: '' until the page has been checked
  // against the platform, then "YYYY-MM-DD <repo>@<sha>".
  verified?: string
}
export type Filter = {
  type?: string
  domain?: string
  shelf?: string
  topic?: string
  part?: string
  severity?: string
  status?: string
  // Pages that carry `verified`: 'no' still unchecked, 'yes' checked.
  verified?: 'no' | 'yes'
  // 'current' hides archived, superseded and withdrawn pages and templates;
  // 'live' also hides proposals; 'all' hides nothing.
  scope?: 'current' | 'live' | 'all'
}
const filler = new Set(
  'a an the is are was be of to in on at for and or it its my not no does do why how what when with from'.split(
    ' ',
  ),
)
export function terms(query: string) {
  const all = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const kept = all.filter((w) => !filler.has(w))
  return kept.length ? kept : all
}
export function allowed(p: Entry, f: Filter) {
  if (f.type && (p.type || p.kind.toLowerCase()) !== f.type) return false
  if (f.domain && p.section !== f.domain) return false
  if (f.shelf && p.shelf !== f.shelf) return false
  if (f.topic && p.topic !== f.topic) return false
  if (f.part && p.part !== f.part) return false
  if (f.severity && !p.severity.includes(f.severity)) return false
  if (f.status && p.lifecycle !== f.status) return false
  if (
    f.verified &&
    (p.verified === undefined || (f.verified === 'yes') !== !!p.verified)
  )
    return false
  // Asking for a status or for templates is asking on purpose.
  if (f.status || f.type === 'template' || f.scope === 'all') return true
  if (p.historical || p.type === 'template') return false
  return f.scope === 'live' ? p.current : true
}
const stem = (file: string) =>
  file
    .slice(file.lastIndexOf('/') + 1)
    .replace(/\.md$/, '')
    .toLowerCase()
// Restore term counts once when the browser loads the compact index.
export function expandIndex(index: Record<string, Doc>) {
  for (const file in index) {
    index[file].parts = index[file].parts.map((part) =>
      part
        .split('|')
        .map((group, i) => (group ? (group + ' ').repeat(i + 1) : ''))
        .join(''),
    )
  }
  return index
}
type Body = string | Doc
function ranker(query: string) {
  const phrase = query.trim().toLowerCase()
  const words = [...new Set(terms(query))]
  // Keep negation for troubleshooting intent even when tokenization ignores it.
  const troubleshooting =
    /\b(not|fails?|failed|stuck|unable|cannot|down|broken)\b/.test(phrase)
  const patterns = words.map(
    (w) => new RegExp('(?<![\\p{L}\\p{N}])' + w + '(?![\\p{L}\\p{N}])', 'gu'),
  )
  const count = (text: string) =>
    patterns.filter((re) => text.search(re) >= 0).length
  return (p: Entry, body: Body = { parts: [] }) => {
    const doc = typeof body === 'string' ? { parts: [body] } : body
    const parts = doc.parts
    const title = p.title.toLowerCase(),
      name = p.file.toLowerCase(),
      metrics = (p.metrics || '').toLowerCase(),
      lead = (p.summary || '').toLowerCase()
    const metadata = [title, name, metrics, lead].join(' ')
    if (
      !words.length ||
      patterns.some(
        (re) =>
          metadata.search(re) < 0 &&
          !parts.some((part) => part.search(re) >= 0),
      )
    )
      return { s: 0, p }
    let base =
      count(title) * 24 +
      count(name) * 8 +
      count(metrics) * 30 +
      count(lead) * 12
    if (title === phrase || stem(name) === phrase) base += 1000
    else if (count(title) === words.length) base += 200
    if (metrics && count(metrics) === words.length) base += 150
    // An alert runbook is named for its alert; a procedure on the same shelf
    // ranks as a guide does.
    if (p.type === 'runbook' && p.current && /\/[A-Z][^/]*$/.test(p.file))
      base += 10
    if (troubleshooting && p.shelf === 'runbooks' && p.current) {
      if (p.type === 'hub' && count(title + ' ' + lead) === words.length)
        base += 120
      if (p.lifecycle === 'active' && p.topic && words.includes(p.topic))
        base += 70
    }
    if (!p.current) base -= 30
    // A linked description can boost an eligible page, never supply a missing word.
    const hintMatches = Math.max(
      0,
      ...(doc.hints ?? []).map((hint) => count(hint.toLowerCase())),
    )
    base += hintMatches * 35
    if (hintMatches === words.length) base += 180
    let best = 0,
      matchedSection: Heading | undefined
    for (const [i, part] of parts.entries()) {
      const heading = doc.headings?.[i - 1]
      const h = heading?.title.toLowerCase() ?? ''
      const n = count(h)
      const frequencies = patterns.map((re) => part.match(re)?.length ?? 0)
      // Reward repeated evidence with diminishing returns and favor sections
      // where even the least frequent query word occurs several times.
      let value =
        n * 35 + frequencies.reduce((sum, f) => sum + 10 * Math.log2(1 + f), 0)
      if (frequencies.every(Boolean))
        value += 30 + 20 * Math.log2(Math.min(...frequencies))
      if (h === phrase) value += 200
      else if (n === words.length) value += 100
      if (value > best) {
        best = value
        matchedSection = heading
      }
    }
    return {
      s: Math.max(1, base + best),
      p: matchedSection ? { ...p, matchedSection } : p,
    }
  }
}
export function score(p: Entry, query: string, text?: Body) {
  return ranker(query)(p, text).s
}
export function search(
  catalog: Entry[],
  query: string,
  filter: Filter = {},
  text: Record<string, Body> = {},
  limit = 12,
): (Entry & { matchedSection?: Heading })[] {
  if (!query.trim()) return []
  const rank = ranker(query)
  return catalog
    .filter((p) => allowed(p, filter))
    .map((p) => rank(p, text[p.file]))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.title.localeCompare(b.p.title))
    .slice(0, limit)
    .map((x) => x.p)
}
// The line a page shows about its check against the platform, if it takes part.
export const checked = (verified?: string) =>
  verified === undefined
    ? ''
    : verified
      ? 'Checked against the platform on ' + verified.split(' ')[0]
      : 'Not yet checked against the platform'
// The label a result shows: Runbook · Warning · Active.
export const label = (p: Entry) =>
  [p.kind, ...p.severity, p.lifecycle]
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join(' · ')
