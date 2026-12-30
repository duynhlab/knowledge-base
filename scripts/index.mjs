import { revision } from './revision.mjs'
import { terms } from '../src/search.ts'
import { graph } from './graph.mjs'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path/posix'
import { parseMarkdown } from '@tanstack/markdown/parser'
import { renderHtml } from '@tanstack/markdown/html'
import { calloutsExtension } from '@tanstack/markdown/extensions/callouts'
import Slugger from 'github-slugger'
import hljs from 'highlight.js/lib/common'
import mermaid from 'mermaid'
import { createHash } from 'node:crypto'
import {
  frontmatter,
  body,
  classify,
  outline,
  summarize,
  readable,
  successors,
} from './meta.mjs'
import { place, address, navigation } from './lib/place.mjs'

// The docs are this repository's own: their revision is its commit. A
// working tree indexed for the MCP server brings its own record.
const origin = fs.existsSync('knowledge/source.json')
  ? JSON.parse(fs.readFileSync('knowledge/source.json', 'utf8'))
  : revision('.')
// The repositories a page may link into with repo:<name>/<path>. A relative
// link that leaves docs/ points at the default one.
const known = JSON.parse(fs.readFileSync('knowledge/repos.json', 'utf8'))
const { url: github, ref } = known.repos[known.default]
// The parser drops a scheme it does not know; repo: is ours to resolve.
const urlTransform = (href, kind, safe) =>
  kind === 'link' && /^repo:/i.test(href) ? href : safe
// blob for a file, tree for a folder: a path that ends in / or has no extension.
const hosted = (repo, dest, suffix = '') =>
  repo.url +
  (/\.[a-z0-9]+$/i.test(path.basename(dest)) && !dest.endsWith('/')
    ? '/blob/'
    : '/tree/') +
  repo.ref +
  (dest ? '/' + dest.replace(/\/+$/, '') : '') +
  suffix
const moved = JSON.parse(fs.readFileSync('knowledge/redirects.json', 'utf8'))
// The site refuses a page with no home; a project's working tree is read as it is.
const strict = origin.tree !== 'working tree'
const list = fs.readdirSync('docs', { recursive: true, withFileTypes: true })
const files = new Set(
  list
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath.replaceAll('\\', '/'), e.name))
    .sort(),
)
const pages = [...files].filter((p) => p.endsWith('.md'))
const kept = new Set()
// Diagram sources and PNG copies of an SVG stay in the repository.
for (const f of [...files])
  if (
    /\.(drawio|ir\.yaml)$/.test(f) ||
    f.endsWith('validate-baseline.json') ||
    (/\/img\/[^/]+\.png$/.test(f) &&
      files.has(f.replace('/img/', '/').replace(/\.png$/, '.svg')))
  )
    files.delete(f) && kept.add(f)
const route = address
const routes = new Map(pages.map((p) => [p, route(p).replace(/\/+/g, '/')]))
if (new Set(routes.values()).size !== pages.length)
  throw Error('Duplicate page route')
const data = '.generated'
fs.rmSync(data, { recursive: true, force: true })
fs.mkdirSync(data + '/pages', { recursive: true })
fs.mkdirSync(data + '/public/raw', { recursive: true })
fs.mkdirSync(data + '/articles', { recursive: true })
fs.mkdirSync(data + '/meta', { recursive: true })
for (const file of files) {
  const out = data + '/public/raw/' + file
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.copyFileSync(file, out)
}
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'auto',
})
// With theme 'auto' Mermaid ships its dark palette under the OS preference.
// The site has its own toggle, so the block is keyed to that instead.
const themed = /@media \(prefers-color-scheme:\s*dark\)\{([^{}]*\{[^{}]*\})\}/g
function siteTheme(svg, file) {
  const out = svg.replace(themed, ":root[data-dark='true'] $1")
  if (out === svg || out.includes('prefers-color-scheme'))
    throw Error(
      'Mermaid no longer writes its dark palette as expected: ' + file,
    )
  return out
}
// A Draw.io image linked to its own file becomes a diagram figure, so it
// gets the same zoom as a drawn one and the raw file is a link beside it.
const drawio = (html) =>
  html.replace(
    /<p><a href="([^"]+\.svg)">(<img src="\1"[^>]*>)<\/a>((?:(?!<\/?p[ >])[\s\S])*?)<\/p>/g,
    (all, href, img, rest) =>
      `<figure class="diagram drawn">${img}<a href="${href}">Open SVG</a></figure>` +
      (rest.trim() ? '<p>' + rest.trim() + '</p>' : ''),
  )
// Draw diagrams here, so pages ship SVG and no diagram runtime. A diagram
// that fails to parse keeps its source block.
async function diagrams(html, file) {
  const blocks = [
    ...html.matchAll(
      /<pre[^>]*data-lang="mermaid"[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/g,
    ),
  ]
  let out = html
  for (const [i, [block, code]] of blocks.entries()) {
    const source = code
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')
    const id =
      'd' +
      createHash('sha256')
        .update(file + i)
        .digest('hex')
        .slice(0, 12)
    let svg
    try {
      svg = (await mermaid.render(id, source)).svg
    } catch {
      failed.push(file)
      continue
    }
    out = out.replace(
      block,
      () => '<figure class="diagram">' + siteTheme(svg, file) + '</figure>',
    )
  }
  return drawio(out)
}
const failed = []
const drift = []
const catalog = [],
  incoming = new Map(),
  outside = new Set(),
  unresolved = new Set()
const save = (file, value) =>
  fs.writeFileSync(data + '/' + file, JSON.stringify(value))
const descriptions = new Map()
const fulltext = {},
  words = {}
const chips = ['type', 'status', 'category', 'audience', 'adoption']
const hidden = new Set(['title', 'summary', 'verified', ...chips])
const text = (n) => n.value ?? (n.children || []).map(text).join('')
const escaped = (code) =>
  code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
for (const file of pages) {
  const source = fs.readFileSync(file, 'utf8')
  const meta = frontmatter(source, file)
  const kind = classify(meta, file)
  const state = kind.state
  const slugger = new Slugger()
  const ast = parseMarkdown(source, {
    headingIds: (title) => slugger.slug(title),
    urlTransform,
    extensions: [calloutsExtension()],
  })
  const headings = ast.children
    .filter((n) => n.type === 'heading')
    .map((n) => ({ title: text(n), id: n.id, level: n.depth }))
  const title =
    meta.title || headings.find((h) => h.level === 1)?.title || readable(file)
  const url = routes.get(file)
  const home = place(file, strict)
  // The name older parts of the site group by: the topic, or the shelf.
  const section =
    home.shelf === 'guides' ? home.part || home.topic || 'overview' : home.shelf
  const links = new Set()
  function resolve(href) {
    if (href?.includes('{')) return ''
    const named = href?.match(/^repo:([^/#?]*)\/?([^#?]*)(.*)$/i)
    if (named) {
      const repo = Object.hasOwn(known.repos, named[1]) && known.repos[named[1]]
      if (repo) return hosted(repo, named[2], named[3])
      unresolved.add(file + ' -> ' + href)
      return ''
    }
    if (!href || /^(?:#|[a-z][a-z0-9+.\-]*:|\/\/)/i.test(href)) return href
    const [, name, suffix] = href.match(/^([^?#]*)(.*)$/)
    let clean = name
    try {
      clean = decodeURIComponent(name)
    } catch {}
    const dest = path
      .resolve('/', path.dirname(file), clean)
      .slice(1)
      .replace(/\/$/, '')
    const local = [dest, dest + '/README.md', dest + '.md'].find((d) =>
      routes.has(d),
    )
    if (local) {
      if (local !== file) links.add(local)
      return routes.get(local) + suffix
    }
    if (files.has(dest)) return '/raw/' + dest + suffix
    if (
      dest.startsWith('docs/') &&
      [...files].some((f) => f.startsWith(dest + '/'))
    ) {
      return '/docs/?q=' + encodeURIComponent(dest + '/')
    }
    if (kept.has(dest)) {
    } else if (dest.startsWith('docs/')) unresolved.add(file + ' -> ' + href)
    else outside.add(file + ' -> ' + dest)
    return hosted({ url: github, ref }, dest, suffix)
  }
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'link') node.href = resolve(node.href)
    if (node.type === 'image' && node.src.includes('/badge.svg')) {
      node.type = 'text'
      node.value = node.alt || 'Check workflow'
      delete node.src
    } else if (node.type === 'image') node.src = resolve(node.src)
    for (const field of Object.values(node))
      if (Array.isArray(field)) field.flat().forEach(walk)
  }
  walk(ast)
  // Guide tables often describe a task more directly than the linked title.
  if (kind.current)
    for (const table of ast.children.filter((n) => n.type === 'table')) {
      for (const [first, second, ...rest] of table.rows) {
        const link = first.children[0]
        if (
          rest.length ||
          !second ||
          link?.type !== 'link' ||
          !link.href.startsWith('/')
        )
          continue
        if (!descriptions.has(link.href)) descriptions.set(link.href, new Set())
        descriptions.get(link.href).add(text(second))
      }
    }
  for (const key of links) {
    if (!incoming.has(key)) incoming.set(key, [])
    incoming.get(key).push(file)
  }
  const html = await diagrams(
    renderHtml(ast, {
      highlighter: (src, lang) =>
        lang && hljs.getLanguage(lang)
          ? hljs.highlight(src, { language: lang, ignoreIllegals: true }).value
          : escaped(src),
    }),
    file,
  )
  const markdown = body(source)
  const sections = outline(
    markdown,
    headings.map((h) => h.id),
  )
  if (sections.length !== headings.length) drift.push(file)
  const lead = summarize(meta, markdown, sections, title)
  const summary =
    lead.from === 'title' && kind.kind === 'Generated'
      ? 'Generated reference. Change its generator, not this file.'
      : lead.summary
  const inline = (value) => {
    const part = parseMarkdown(String(value), { urlTransform })
    walk(part)
    return renderHtml(part)
      .trim()
      .replace(/^<p>([\s\S]*)<\/p>$/, '$1')
  }
  const facts = Object.entries(meta)
    .filter(
      ([key, value]) =>
        !hidden.has(key) &&
        // A severity that is only its levels is already shown as chips.
        (key !== 'severity' ||
          value.replace(/critical|warning|info|[\s,/]/gi, '')),
    )
    .map(([key, value]) => ({
      label: key[0].toUpperCase() + key.slice(1).replaceAll('_', ' '),
      html: inline(value),
    }))
  const tags = Object.fromEntries(
    chips.filter((key) => meta[key]).map((key) => [key, meta[key]]),
  )
  // A current page may name a partial successor; only a retired one sends
  // its reader on.
  const next = successors(meta).map(({ title, href }) => {
    const dest = path
      .resolve('/', path.dirname(file), href.split('#')[0])
      .slice(1)
    const target = [dest, dest + '/README.md'].find((d) => routes.has(d))
    if (!target) throw Error('Unknown superseded_by in ' + file + ': ' + href)
    return { title, url: routes.get(target) }
  })
  const replacements = kind.historical ? next : []
  const aliases = moved.anchors[file] || {}
  for (const id of Object.values(aliases))
    if (!sections.some((x) => x.id === id))
      throw Error('Redirect to a missing anchor in ' + file + ': ' + id)
  const entry = {
    file,
    url,
    title,
    section,
    ...home,
    state,
    summary,
    kind: kind.kind,
    lifecycle: kind.lifecycle,
    severity: kind.severity,
    historical: kind.historical,
    current: kind.current,
    ...tags,
    metrics: meta.metrics || meta.metric,
    // Present only on a page that carries the key: '' until someone has
    // checked the page against the platform, then the date and commit.
    verified: meta.verified?.trim(),
  }
  const page = {
    ...entry,
    summaryFrom: lead.from,
    replacement: replacements[0]?.url,
    replacements,
    tags,
    facts,
    headings,
    outline: sections.map(({ id, title, level, start, end }) => ({
      id,
      title,
      level,
      start,
      end,
    })),
    aliases,
    html,
    links: [...links],
  }
  const name = file.slice(5).replaceAll('/', '~')
  save('pages/' + name + '.json', page)
  // The site reads the article and the rest apart, so a prerendered page
  // does not carry its article a second time inside its hydration data.
  const { html: article, outline: _, ...rest } = page
  save('meta/' + name + '.json', rest)
  fs.writeFileSync(data + '/articles/' + name + '.html', article)
  catalog.push(entry)
  // Keep disjoint passages so nested headings don't duplicate their parents.
  const parts = sections.filter((s) => s.level > 1)
  const starts = [
    0,
    ...parts.map((s) => source.length - markdown.length + s.start),
  ]
  const passages = starts.map((start, i) =>
    source.slice(start, starts[i + 1]).toLowerCase(),
  )
  const heads = parts.map(({ id, title }) => ({ id, title }))
  fulltext[file] = { parts: passages, headings: heads }
  // Group tokens by frequency for the browser. A pipe advances the
  // count by one, keeping the common singletons free of numeric tags.
  words[file] = { headings: heads }
  words[file].parts = passages.map((part) => {
    const counts = new Map()
    for (const word of terms(part.replace(/```mermaid[\s\S]*?```/g, ' '))) {
      counts.set(word, (counts.get(word) ?? 0) + 1)
    }
    const groups = []
    for (const [word, count] of counts) {
      const group = (groups[count - 1] ??= [])
      group.push(word)
    }
    return groups.map((group) => group.join(' ')).join('|')
  })
}
for (const entry of catalog) {
  const hints = descriptions.get(entry.url)
  if (hints) fulltext[entry.file].hints = words[entry.file].hints = [...hints]
}
save('catalog.json', catalog)
// What every page downloads: enough to navigate and filter. Summaries and
// metric names arrive with the first search.
save(
  'nav.json',
  catalog.map(({ summary, metrics, ...page }) => page),
)
// Which docs and which build a deployed site is.
let build = 'unknown'
try {
  build = execFileSync(
    'git',
    ['-C', path.dirname(fileURLToPath(import.meta.url)), 'rev-parse', 'HEAD'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim()
} catch {}
save('public/version.json', {
  // No repository: the site is public and the docs repository is not.
  docs: {
    ref: origin.ref,
    branch: origin.branch,
    uncommitted: origin.uncommitted,
  },
  build,
})
save('incoming.json', Object.fromEntries(incoming))
save('fulltext.json', fulltext)
save('public/search.json', words)
// llms.txt links are absolute: SITE_URL, or the production origin on record.
const base = (
  process.env.SITE_URL ||
  JSON.parse(fs.readFileSync('knowledge/site.json', 'utf8')).url
).replace(/\/$/, '')
const lines = [
  '# Duy · Engineering knowledge base',
  '',
  '> Homelab documentation. Check deployment claims against manifests. Design records can include proposals. Ignore archived material for current procedures.',
  '',
]
for (const s of new Set(catalog.map((c) => c.section))) {
  const listed = catalog.filter((c) => c.section === s && c.type !== 'template')
  if (!listed.length) continue
  lines.push('## ' + s, '')
  for (const p of listed)
    lines.push(
      '- [' +
        p.title +
        '](' +
        base +
        '/raw/' +
        p.file +
        ') · ' +
        [p.kind, p.lifecycle].filter(Boolean).join(', ') +
        ' — ' +
        p.summary,
    )
  lines.push('')
}
fs.writeFileSync(data + '/public/llms.txt', lines.join('\n'))
// What the host answers for a path it does not hold. It stands alone: no
// script or stylesheet of the site is needed to read it.
fs.writeFileSync(
  data + '/public/404.html',
  `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found · duynhlab</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.6 system-ui, sans-serif; max-width: 34rem; margin: 18vh auto; padding: 0 1.5rem; }
  h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
  p { margin: 0 0 1.25rem; opacity: 0.8; }
  a { margin-right: 1.25rem; }
</style>
<h1>Page not found</h1>
<p>No page lives at this address. It may have moved or been renamed.</p>
<a href="/docs/">Browse all guides</a>
<a href="/">Home</a>
</html>
`,
)
// Static assets take their headers from this file. The noindex rule is for
// the beta: remove it at public launch. Raw pages are Markdown in UTF-8;
// images under /raw/ keep the type of their extension.
fs.writeFileSync(
  data + '/public/_headers',
  [
    '/*\n  X-Robots-Tag: noindex',
    '/llms.txt\n  Content-Type: text/plain; charset=utf-8',
    '/raw/*.md\n  Content-Type: text/markdown; charset=utf-8',
  ].join('\n\n') + '\n',
)
// A page that moved keeps its old address.
// Test fixtures belong to the E2E repository. Never index their contents here.
const fixtures = 'main/local-stack/docs/e2e-seed-data.md'
const fixturePage = 'https://github.com/duynhlab/homelab/blob/' + fixtures
const hops = [
  '/docs/platform/seed-data/ ' + fixturePage + ' 301',
  '/raw/docs/platform/seed-data.md https://raw.githubusercontent.com/duynhlab/homelab/' + fixtures + ' 301',
]
for (const [from, to] of Object.entries(moved.pages)) {
  // A page that left the site sends its old addresses to the file that has it.
  if (/^https:/.test(to)) {
    const raw = to
      .replace('https://github.com/', 'https://raw.githubusercontent.com/')
      .replace('/blob/', '/')
    hops.push(route(from) + ' ' + to + ' 301')
    hops.push('/raw/' + from + ' ' + raw + ' 301')
    continue
  }
  if (!routes.has(to)) throw Error('Redirect to a missing page: ' + to)
  // An old /guides/ address reaches the rule of its /docs/ twin through the
  // last rule. A path that names a page again (docs/databases/README.md) has
  // no such twin, so it needs its own rule.
  const was = route(from)
  if (routes.has(from))
    hops.push(was.replace('/docs/', '/guides/') + ' ' + routes.get(to) + ' 301')
  else {
    hops.push(was + ' ' + routes.get(to) + ' 301')
    hops.push('/raw/' + from + ' /raw/' + to + ' 301')
  }
}
// Cloudflare ignores static rules after the first 2,000.
if (hops.length > 2000)
  throw Error('Too many redirects for Cloudflare: ' + hops.length)
hops.push('/guides/* /docs/:splat 301')
if (hops.length)
  fs.writeFileSync(data + '/public/_redirects', hops.join('\n') + '\n')
if (origin.fingerprint === undefined) {
  const hash = createHash('sha256')
  for (const file of [...files].sort())
    hash.update(file + '\0').update(fs.readFileSync(file))
  origin.fingerprint = hash.digest('hex').slice(0, 16)
}
save('source.json', origin)
save('public/catalog.json', catalog)
save('link-report.json', {
  ...origin,
  outline: drift,
  outside: [...outside],
  unresolved: [...unresolved],
})
console.log({
  pages: pages.length,
  files: files.size,
  backlinks: [...incoming.values()].flat().length,
  outside: outside.size,
  unresolved: unresolved.size,
  unverified: catalog.filter((p) => p.verified === '').length,
  diagramsFailed: failed.length,
  outlineDrift: drift.length,
  redirects: Object.keys(moved.pages).length,
})

save('navigation.json', navigation(catalog, strict))
save('graph.json', graph(catalog, incoming))
