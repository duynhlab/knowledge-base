// Ranking shared by the site's search box and the MCP server, so both
// answer from one rule. Nothing here names a page.
export type Entry = {
  file: string
  url: string
  title: string
  section: string
  summary: string
  kind: string
  lifecycle: string
  severity: string[]
  historical: boolean
  current: boolean
  metrics?: string
  type?: string
  state: string
}
export type Filter = {
  type?: string
  domain?: string
  severity?: string
  status?: string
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
  const all = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const kept = all.filter((w) => !filler.has(w))
  return kept.length ? kept : all
}
export function allowed(p: Entry, f: Filter) {
  if (f.type && (p.type || p.kind.toLowerCase()) !== f.type) return false
  if (f.domain && p.section !== f.domain) return false
  if (f.severity && !p.severity.includes(f.severity)) return false
  if (f.status && p.lifecycle !== f.status) return false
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
// 0 when a query word is found nowhere. `text` is the page's words when
// they are loaded; without it only names, metrics and summaries match.
export function score(p: Entry, query: string, text?: string) {
  const phrase = query.toLowerCase().trim()
  const words = terms(phrase)
  const title = p.title.toLowerCase()
  const name = p.file.toLowerCase()
  const metrics = (p.metrics || '').toLowerCase()
  const lead = p.summary.toLowerCase()
  let total = 0
  for (const w of words) {
    const hit =
      (title.includes(w) ? 40 : 0) +
      (name.includes(w) ? 15 : 0) +
      (metrics.includes(w) ? 30 : 0) +
      (lead.includes(w) ? 12 : 0) +
      (text?.includes(w) ? 2 : 0)
    if (!hit) return 0
    total += hit
  }
  if (title === phrase || stem(p.file) === phrase) total += 1000
  else if (title.startsWith(phrase)) total += 250
  else if (title.includes(phrase)) total += 200
  if (metrics.includes(phrase)) total += 150
  if (lead.includes(phrase)) total += 60
  if (text?.includes(phrase)) total += 20
  // A procedure for a live alert outranks a page that only mentions it.
  if (p.type === 'runbook' && p.current) total += 25
  if (!p.current) total -= 30
  return Math.max(total, 1)
}
export function search(
  catalog: Entry[],
  query: string,
  filter: Filter = {},
  text: Record<string, string> = {},
  limit = 12,
) {
  if (!query.trim()) return []
  return catalog
    .filter((p) => allowed(p, filter))
    .map((p) => ({ p, s: score(p, query, text[p.file]) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.title.localeCompare(b.p.title))
    .slice(0, limit)
    .map((x) => x.p)
}
// The label a result shows: Runbook · Warning · Active.
export const label = (p: Entry) =>
  [p.kind, ...p.severity, p.lifecycle]
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join(' · ')
