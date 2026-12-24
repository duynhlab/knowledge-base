import { graph } from './graph.mjs'
import fs from 'node:fs'
import path from 'node:path/posix'
import { parseMarkdown } from '@tanstack/markdown/parser'
import { renderHtml } from '@tanstack/markdown/html'
import Slugger from 'github-slugger'
import hljs from 'highlight.js/lib/common'
import mermaid from 'mermaid'
import { createHash } from 'node:crypto'

const { repository: github, ref } = JSON.parse(
  fs.readFileSync('knowledge/source.json', 'utf8'),
)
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
const route = (file) =>
  '/guides/' +
  file
    .substring(5)
    .replace(/(^|\/)README\.md$/i, '')
    .replace(/\.md$/, '') +
  '/'
const routes = new Map(pages.map((p) => [p, route(p).replace(/\/+/g, '/')]))
if (new Set(routes.values()).size !== pages.length)
  throw Error('Duplicate page route')
const data = '.generated'
fs.rmSync(data, { recursive: true, force: true })
fs.mkdirSync(data + '/pages', { recursive: true })
fs.mkdirSync(data + '/public/raw', { recursive: true })
for (const file of files) {
  const out = data + '/public/raw/' + file
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.copyFileSync(file, out)
}
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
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
    try {
      const { svg } = await mermaid.render(id, source)
      out = out.replace(
        block,
        () => '<figure class="diagram">' + svg + '</figure>',
      )
    } catch {
      failed.push(file)
    }
  }
  return out
}
const failed = []
const catalog = [],
  incoming = new Map(),
  outside = new Set(),
  unresolved = new Set()
const save = (file, value) =>
  fs.writeFileSync(data + '/' + file, JSON.stringify(value))
const fulltext = {},
  words = {}
// Frontmatter is one `key: value` per line; a value is plain text or a
// JSON string. homelab's docs check enforces the same shape.
function frontmatter(source, file) {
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
const chips = ['type', 'status', 'severity', 'category', 'audience', 'adoption']
const hidden = new Set(['title', 'summary', 'replaced_by', ...chips])
const sentence = (value) => {
  const lead = value.replace(/\s+/g, ' ').trim()
  const first = lead.match(/^.{24,}?[.?!](?=\s|$)/)?.[0] || lead
  return first.length <= 200
    ? first
    : first.slice(0, 199).replace(/\s+\S*$/, '') + '…'
}
const text = (n) => n.value ?? (n.children || []).map(text).join('')
const escaped = (code) =>
  code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
for (const file of pages) {
  const source = fs.readFileSync(file, 'utf8')
  const meta = frontmatter(source, file)
  const status = (meta.status || '').toLowerCase()
  const state =
    meta.type === 'template'
      ? 'Template'
      : status === 'archived'
        ? 'Archived'
        : status.startsWith('not deployed')
          ? 'Not deployed'
          : /^(proposed|draft)\b/.test(status)
            ? 'Proposed'
            : ['adr', 'rfc', 'research'].includes(meta.type) ||
                file.startsWith('docs/proposals/')
              ? 'Design record'
              : 'Guide'
  const slugger = new Slugger()
  const ast = parseMarkdown(source, {
    headingIds: (title) => slugger.slug(title),
  })
  const headings = ast.children
    .filter((n) => n.type === 'heading')
    .map((n) => ({ title: text(n), id: n.id, level: n.depth }))
  const title =
    meta.title ||
    headings.find((h) => h.level === 1)?.title ||
    path.basename(file, '.md')
  const url = routes.get(file)
  const section = file.split('/')[1].replace('README.md', 'overview')
  const links = new Set()
  function resolve(href) {
    if (href?.includes('{')) return ''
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
      return '/guides/?q=' + encodeURIComponent(dest + '/')
    }
    if (kept.has(dest)) {
    } else if (dest.startsWith('docs/')) unresolved.add(file + ' -> ' + href)
    else outside.add(file + ' -> ' + dest)
    const kind = /\.[a-z0-9]+$/i.test(path.basename(dest)) ? 'blob' : 'tree'
    return github + '/' + kind + '/' + ref + '/' + dest + suffix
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
  const blocks = ast.children
  const meaning = blocks.findIndex(
    (n) => n.type === 'heading' && text(n) === 'Meaning',
  )
  const first = blocks.find(
    (n, i) => i > meaning && n.type === 'paragraph' && text(n).length > 32,
  )
  const summary = meta.summary || sentence(first ? text(first) : title)
  const inline = (value) => {
    const part = parseMarkdown(String(value))
    walk(part)
    return renderHtml(part)
      .trim()
      .replace(/^<p>([\s\S]*)<\/p>$/, '$1')
  }
  const facts = Object.entries(meta)
    .filter(([key]) => !hidden.has(key))
    .map(([key, value]) => ({
      label: key[0].toUpperCase() + key.slice(1).replaceAll('_', ' '),
      html: inline(value),
    }))
  const tags = Object.fromEntries(
    chips.filter((key) => meta[key]).map((key) => [key, meta[key]]),
  )
  const replacedBy = meta.replaced_by && 'docs/' + meta.replaced_by
  if (replacedBy && !routes.has(replacedBy))
    throw Error('Unknown replaced_by in ' + file)
  const page = {
    file,
    url,
    title,
    section,
    state,
    summary,
    replacement: routes.get(replacedBy),
    tags,
    facts,
    headings,
    html,
    links: [...links],
  }
  save('pages/' + file.slice(5).replaceAll('/', '~') + '.json', page)
  catalog.push({ file, url, title, section, state, summary, ...tags })
  fulltext[file] = source.toLowerCase()
  // The site's index keeps each word of a page once: enough to match
  // every query word, a fraction of the full text.
  words[file] = [
    ...new Set(
      source
        .replace(/```mermaid[\s\S]*?```/g, ' ')
        .toLowerCase()
        .match(/[a-z0-9][a-z0-9_.:\/-]{1,39}/g) || [],
    ),
  ].join(' ')
}
save('catalog.json', catalog)
save('incoming.json', Object.fromEntries(incoming))
save('fulltext.json', fulltext)
save('public/search.json', words)
const base = (process.env.SITE_URL || '').replace(/\/$/, '')
const lines = [
  '# Duy · Engineering knowledge base',
  '',
  '> Homelab documentation. Check deployment claims against manifests. Design records can include proposals. Ignore archived material for current procedures.',
  '',
]
for (const s of new Set(catalog.map((c) => c.section))) {
  lines.push('## ' + s, '')
  for (const p of catalog.filter(
    (c) => c.section === s && c.state !== 'Template',
  )) {
    lines.push(
      '- [' +
        p.title +
        '](' +
        base +
        '/raw/' +
        p.file +
        ') · ' +
        (p.type && p.state === 'Guide' ? p.type : p.state) +
        ' — ' +
        p.summary,
    )
  }
  lines.push('')
}
fs.writeFileSync(data + '/public/llms.txt', lines.join('\n'))
// Beta: keep the hosted site out of search engines. Remove at public launch.
fs.writeFileSync(data + '/public/_headers', '/*\n  X-Robots-Tag: noindex\n')
save('public/catalog.json', catalog)
save('link-report.json', {
  source: github,
  ref,
  outside: [...outside],
  unresolved: [...unresolved],
})
console.log({
  pages: pages.length,
  files: files.size,
  backlinks: [...incoming.values()].flat().length,
  outside: outside.size,
  unresolved: unresolved.size,
  diagramsFailed: failed.length,
})

const modules = JSON.parse(fs.readFileSync('knowledge/modules.json', 'utf8'))
const byFile = new Map(catalog.map((p) => [p.file, p]))
function navPage(file, label) {
  const page = byFile.get(file)
  if (!page || page.state !== 'Guide')
    throw Error('Missing or inactive module page ' + file)
  const short = page.title.split(/ — | – /)[0]
  return { file, url: page.url, label: label || short }
}
const nav = modules.map((m) => {
  const named = (p) => 'docs/' + p + '.md'
  const chapters = m.numbered
    ? pages.filter(
        (f) =>
          path.dirname(f) === 'docs/' + m.numbered &&
          /^\d\d-/.test(path.basename(f)),
      )
    : m.chapters.map(named)
  if (m.labels && m.labels.length !== chapters.length)
    throw Error('Chapter label mismatch: ' + m.name)
  return {
    name: m.name,
    overview: navPage(named(m.overview), 'Overview'),
    chapters: chapters.map((f, i) => navPage(f, m.labels?.[i])),
    operations: (m.operations || []).map((p) => navPage(named(p))),
  }
})
save('navigation.json', nav)
save('graph.json', graph(catalog, incoming))
