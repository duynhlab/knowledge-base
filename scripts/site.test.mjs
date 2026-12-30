import test from 'node:test'
import { place } from './lib/place.mjs'
import { classify } from './meta.mjs'
import { parseMarkdown } from '@tanstack/markdown/parser'
import { renderHtml } from '@tanstack/markdown/html'
import { calloutsExtension } from '@tanstack/markdown/extensions/callouts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { Client } from '@modelcontextprotocol/client'

test('All docs have static HTML, raw bytes and a unique URL', () => {
  const catalog = JSON.parse(fs.readFileSync('.generated/catalog.json'))
  assert.equal(catalog.length, new Set(catalog.map((p) => p.url)).size)
  for (const { file, url } of catalog) {
    assert.ok(
      fs
        .readFileSync('dist/client' + url + 'index.html', 'utf8')
        .includes('<article>'),
      url,
    )
    assert.deepEqual(
      fs.readFileSync('dist/client/raw/' + file),
      fs.readFileSync(file),
    )
  }
})
test('Read-only MCP over stdio', async () => {
  const client = new Client({ name: 'smoke', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs'],
    }),
  )
  try {
    const call = async (name, args) =>
      JSON.parse(
        (await client.callTool({ name, arguments: args })).content[0].text,
      )
    const result = await call('search_docs', { query: 'envoy gateway' })
    assert.equal(result[0].file, 'docs/networking/envoy-gateway.md')
    assert.ok(
      !(await call('search_docs', { query: 'kong' })).some(
        (p) => p.state === 'Archived',
      ),
    )
    assert.ok(
      (await call('read_doc', { file: result[0].file })).markdown.includes(
        '# Envoy Gateway',
      ),
    )
    assert.ok(
      (await call('related_docs', { file: result[0].file })).linkedFrom.length,
    )
    const [alert] = await call('search_docs', {
      query: 'ClickHouseDiskCritical',
      type: 'runbook',
    })
    assert.deepEqual(alert.severity, ['critical'])
    const start = await call('read_doc', { file: alert.file })
    assert.ok(!start.markdown.startsWith('---'))
    assert.ok(start.facts.Source)
    const part = start.outline.find((s) => s.id === 'meaning')
    const meaning = await call('read_doc', {
      file: alert.file,
      section: 'meaning',
    })
    assert.ok(meaning.markdown.startsWith('## Meaning'))
    assert.equal(meaning.markdown.length, Math.min(part.chars, 12000))
    assert.ok(!meaning.markdown.includes('## Impact'))
    const long = await call('search_docs', { query: 'kind e2e audit seed' })
    assert.ok(long.some((p) => p.matchedSection?.id))
    assert.match(
      await call('read_doc', { file: '../package.json' }),
      /Unknown page/,
    )
    assert.ok(
      (
        await client.readResource({ uri: 'kb://guides' })
      ).contents[0].text.includes('- platform: '),
    )
  } finally {
    await client.close()
  }
})

test('Navigation gives every shelf its topics and every page one place', () => {
  const shelves = JSON.parse(fs.readFileSync('.generated/navigation.json'))
  assert.deepEqual(
    shelves.map((s) => s.key),
    ['guides', 'runbooks', 'decisions'],
  )
  const topic = (shelf, key) =>
    shelves.find((s) => s.key === shelf).topics.find((t) => t.key === key)
  const chapters = (key) =>
    topic('guides', 'databases')
      .parts.find((x) => x.key === key)
      .groups.find((g) => g.key === 'internals').items
  assert.deepEqual(
    topic('guides', 'databases').parts.map((x) => x.key),
    ['postgresql', 'clickhouse', 'valkey'],
  )
  assert.equal(chapters('postgresql').length, 14)
  assert.equal(chapters('clickhouse').length, 12)
  assert.match(chapters('postgresql')[3].url, /04-wal-and-checkpoints/)
  assert.deepEqual(
    topic('runbooks', 'postgresql').groups.map((g) => g.key),
    ['alerts', 'procedures'],
  )
  const seen = new Set()
  for (const shelf of shelves)
    for (const t of shelf.topics) {
      const all = [t, ...(t.parts || [])]
        .flatMap((x) => [
          x.overview,
          ...x.groups.flatMap((g) => [g.lead, ...g.items]),
        ])
        .filter(Boolean)
      for (const p of all) {
        assert.ok(!seen.has(p.file), 'listed twice: ' + p.file)
        seen.add(p.file)
        assert.ok(fs.existsSync('dist/client' + p.url + 'index.html'), p.file)
      }
    }
  // A guide beside the domains is listed above them, and only on its shelf.
  const [guides, ...others] = shelves
  assert.deepEqual(
    guides.pages.map((p) => [p.file, p.url, p.label]),
    [['docs/conventions.md', '/docs/conventions/', 'Docs conventions']],
  )
  assert.ok(others.every((s) => !('pages' in s)))
  for (const p of guides.pages) {
    assert.ok(!seen.has(p.file), 'listed twice: ' + p.file)
    seen.add(p.file)
  }
  const html = fs.readFileSync(
    'dist/client/docs/conventions/index.html',
    'utf8',
  )
  assert.match(html, /class="crumb"[^>]*>.*?Modules<\/a> \/ Docs conventions</s)
  // The writing rules are for authors: the start page links them, not the menu.
  const menu = html.split('<aside')[1].split('</aside>')[0]
  assert.ok(!menu.includes('href="/docs/conventions/"'))
  assert.match(
    fs.readFileSync('dist/client/docs/index.html', 'utf8'),
    /href="\/docs\/conventions\/"/,
  )
  // A page the sidebar does not list has no way in but search. The index of
  // a shelf is the link at the top of its sidebar.
  const catalog = JSON.parse(fs.readFileSync('.generated/catalog.json'))
  const hubs = shelves.map((s) =>
    s.key === 'guides' ? 'docs/README.md' : `docs/${s.key}/README.md`,
  )
  const unlisted = catalog
    .filter((p) => p.shelf !== 'templates' && !seen.has(p.file))
    .map((p) => p.file)
    .filter((file) => !hubs.includes(file))
  assert.deepEqual(unlisted, [])
})
// Follow an old address through the rules, the way Cloudflare applies them.
const rules = () =>
  new Map(
    fs
      .readFileSync('dist/client/_redirects', 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split(' ').slice(0, 2)),
  )
function land(hops, url) {
  for (let step = 0; step < 4; step++) {
    const to =
      hops.get(url) ??
      (url.startsWith('/guides/') ? url.replace('/guides/', '/docs/') : undefined)
    if (!to) return url
    url = to
  }
  throw Error('Redirect loop at ' + url)
}
test('A page outside every topic stops the build, and an old address moves on', () => {
  assert.throws(() => place('docs/nowhere/page.md'), /No topic/)
  assert.deepEqual(place('docs/runbooks/keda/KedaScaledObjectErrors.md'), {
    shelf: 'runbooks',
    topic: 'keda',
    part: '',
    group: '',
  })
  const hops = fs.readFileSync('dist/client/_redirects', 'utf8')
  assert.deepEqual(
    place('docs/databases/postgresql/internals/04-wal-and-checkpoints.md'),
    {
      shelf: 'guides',
      topic: 'databases',
      part: 'postgresql',
      group: 'internals',
    },
  )
  assert.throws(() => place('docs/databases/mongodb/README.md'), /No part/)
  // Today's addresses and the first ones both land on the page.
  for (const from of [
    '/docs/postgresql/poolers/',
    '/guides/databases/poolers/',
  ])
    assert.equal(land(rules(), from), '/docs/databases/postgresql/poolers/')
  assert.ok(!/^\/docs\/databases\/ /m.test(hops))
  assert.equal(
    land(
      rules(),
      '/guides/observability/runbooks/keda/KedaScaledObjectErrors/',
    ),
    '/docs/runbooks/keda/KedaScaledObjectErrors/',
  )
  assert.equal(
    land(rules(), '/guides/databases/'),
    '/docs/databases/postgresql/',
  )
  assert.ok(hops.includes('/guides/* /docs/:splat 301\n'))
  for (const line of hops.trim().split('\n')) {
    const to = line.split(' ')[1]
    if (to.startsWith('/docs/') && !to.includes(':splat'))
      assert.ok(fs.existsSync('dist/client' + to + 'index.html'), line)
  }
})

test('Reading pages expose linked one-hop nodes, full map and module progress', () => {
  const html = fs.readFileSync(
    'dist/client/docs/networking/envoy-gateway/index.html',
    'utf8',
  )
  const rail = html
    .split('class="mini-map"')[1]
    .split('</svg></div>')[0]
    .split('class="mini-caption"')[0]
  const urls = [...rail.matchAll(/href="(\/docs\/[^"]+)"/g)].map(
    (match) => match[1],
  )
  assert.equal(new Set(urls).size, 14)
  for (const url of urls)
    assert.ok(fs.existsSync('dist/client' + url + 'index.html'), url)
  assert.match(rail, /\/graph\/\?file=docs%2Fnetworking%2Fenvoy-gateway.md/)
  assert.match(html, /<progress /)
  assert.match(html, /Mark as read/)
})
test('Diagrams are drawn at build time and no diagram runtime is shipped', () => {
  const html = fs.readFileSync(
    'dist/client/docs/networking/envoy-gateway/index.html',
    'utf8',
  )
  assert.equal(html.match(/<figure class="diagram"><svg /g).length, 3)
  assert.ok(!html.includes('data-lang="mermaid"'))
  assert.ok(!fs.existsSync('dist/client/mermaid.min.js'))
  let drawn = 0
  for (const name of fs.readdirSync('.generated/pages')) {
    const page = JSON.parse(fs.readFileSync('.generated/pages/' + name))
    drawn += page.html.split('<figure class="diagram">').length - 1
    assert.ok(!page.html.includes('data-lang="mermaid"'), name)
  }
  assert.ok(drawn > 380)
})

test('Pages carry frontmatter as data and diagram images, not their sources', () => {
  const page = (name) =>
    JSON.parse(fs.readFileSync('.generated/pages/' + name + '.json'))
  const adr = page('decisions~adr~ADR-055-keda-worker-autoscaling~README.md')
  assert.equal(adr.tags.type, 'adr')
  assert.equal(adr.tags.status, 'accepted')
  assert.ok(
    adr.facts.some((f) => f.label === 'Scope' && f.html.includes('<a ')),
  )
  assert.ok(!adr.html.includes('Decision date'))
  const diagrams = page('services~diagrams~README.md')
  assert.match(
    diagrams.html,
    /<img src="\/raw\/docs\/services\/diagrams\/platform-api\.svg"/,
  )
  assert.ok(
    fs.existsSync('dist/client/raw/docs/services/diagrams/platform-api.svg'),
  )
  assert.ok(
    !fs.existsSync(
      'dist/client/raw/docs/services/diagrams/platform-api.drawio',
    ),
  )
  const html = fs.readFileSync(
    'dist/client/docs/runbooks/clickhouse/ClickHouseDiskCritical/index.html',
    'utf8',
  )
  assert.match(html, /data-tag="severity" data-value="critical"/)
  assert.match(html, /Page details/)
  // One source of section ids: what read_doc accepts is an anchor on the page.
  let sections = 0
  for (const name of fs.readdirSync('.generated/pages')) {
    const page = JSON.parse(fs.readFileSync('.generated/pages/' + name, 'utf8'))
    const anchors = new Set(
      [...page.html.matchAll(/<h[1-6][^>]*\sid="([^"]+)"/g)].map((m) => m[1]),
    )
    for (const s of page.outline) {
      sections++
      assert.ok(anchors.has(s.id), page.file + '#' + s.id)
    }
  }
  assert.ok(sections > 7500)
  // A GitHub alert is a callout, not a quote that shows its marker. No page
  // holds one today, so the renderer is asked directly.
  const alert = renderHtml(
    parseMarkdown('> [!WARNING]\n> Read this first.', {
      extensions: [calloutsExtension()],
    }),
  )
  assert.match(alert, /class="markdown-alert markdown-alert-warning"/)
  for (const name of fs.readdirSync('.generated/pages'))
    assert.doesNotMatch(
      JSON.parse(fs.readFileSync('.generated/pages/' + name, 'utf8')).html,
      /<blockquote>\s*<p>\[!(WARNING|CAUTION|NOTE|TIP|IMPORTANT)\]/,
      name,
    )
  // Diagrams take their theme from the site toggle, never from the OS.
  const css = fs
    .readdirSync('dist/client/assets')
    .filter((f) => f.endsWith('.css'))
    .map((f) => fs.readFileSync('dist/client/assets/' + f, 'utf8'))
    .join('')
  assert.match(
    css,
    /img\[src\$=['"]?\\?\.svg['"]?\][^{}]*\{[^}]*color-scheme:\s*light/,
  )
  assert.match(
    css,
    /\[data-dark=['"]?true['"]?\][^{}]*img\[src\$=['"]?\\?\.svg['"]?\][^{}]*\{[^}]*color-scheme:\s*dark/,
  )
  const drawn = fs
    .readdirSync('.generated/pages')
    .map((f) => fs.readFileSync('.generated/pages/' + f, 'utf8'))
  assert.equal(
    drawn.filter((t) => t.includes('prefers-color-scheme')).length,
    0,
  )
  assert.ok(
    drawn.filter((t) => t.includes(":root[data-dark='true'] svg[data-p="))
      .length > 100,
  )
  // A Draw.io image is a diagram too: it gets the zoom figure, and the raw
  // file is a link beside it, not the click on the image.
  const topology = fs.readFileSync(
    'dist/client/docs/platform/diagrams/index.html',
    'utf8',
  )
  assert.match(
    topology,
    /<figure class="diagram drawn"><img src="\/raw\/docs\/platform\/diagrams\/topology\.svg"[^>]*><a href="\/raw\/docs\/platform\/diagrams\/topology\.svg">Open SVG<\/a><\/figure>/,
  )
  assert.doesNotMatch(topology, /<a href="[^"]*\.svg"><img/)
  // Served by the host for an unknown path, with status 404.
  const lost = fs.readFileSync('dist/client/404.html', 'utf8')
  assert.match(lost, /Page not found/)
  assert.match(lost, /href="\/docs\/"/)
  assert.match(lost, /noindex/)
  // A guide ships its article once: as HTML. The data the page hydrates
  // from holds no copy, and the browser reads the article back from the page.
  const setup = fs.readFileSync(
    'dist/client/docs/platform/setup/index.html',
    'utf8',
  )
  const inline = [...setup.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1].length)
    .reduce((a, b) => a + b, 0)
  assert.ok(inline / setup.length < 0.1, String(inline / setup.length))
  assert.equal(
    setup.split('Bring the platform up on a local Kind cluster').length,
    3,
  )
  assert.ok(!fs.existsSync('dist/client/fragments'))
  // Every page downloads the entry chunk, so summaries stay out of it: they
  // arrive with the first search. The budget is gzip bytes.
  const entry = fs
    .readdirSync('dist/client/assets')
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => fs.readFileSync('dist/client/assets/' + f))
    .sort((a, b) => b.length - a.length)[0]
  assert.ok(!entry.includes('reconciliation error rate for a ScaledObject'))
  assert.ok(zlib.gzipSync(entry).length < 195_000)
  // What is deployed says which docs and which build it is.
  const version = JSON.parse(fs.readFileSync('dist/client/version.json'))
  assert.equal(
    version.docs.ref,
    JSON.parse(fs.readFileSync('.generated/source.json')).ref,
  )
  assert.match(version.build, /^[0-9a-f]{40}$/)
  // The site is public and the docs repository is not: nothing names it.
  for (const file of fs.readdirSync('dist/client', { recursive: true })) {
    const at = 'dist/client/' + file
    if (/\.(js|json|html)$/.test(at) && fs.statSync(at).size < 3_000_000)
      assert.ok(
        !fs.readFileSync(at, 'utf8').includes('duynhlab/knowledge-base'),
        at,
      )
  }
  assert.match(
    fs.readFileSync('dist/client/index.html', 'utf8'),
    new RegExp('docs ' + version.docs.ref.slice(0, 7)),
  )
  // Loaded on the first search only: words by section, with counts.
  assert.ok(fs.statSync('dist/client/search.json').size < 4_500_000)
  const { ref } = JSON.parse(fs.readFileSync('.generated/source.json'))
  assert.match(ref, /^[0-9a-f]{40}$/)
})

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const record = (file) =>
  json('.generated/pages/' + file.slice(5).replaceAll('/', '~') + '.json')
const origin = json('.generated/source.json')
async function withMcp(run) {
  const client = new Client({ name: 'check', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs'],
    }),
  )
  try {
    await run(async (name, args) =>
      JSON.parse(
        (await client.callTool({ name, arguments: args })).content[0].text,
      ),
    )
  } finally {
    await client.close()
  }
}
const keda = 'docs/runbooks/keda/'

test('MCP search ranks alert names, metrics and symptoms from the shared index', async () => {
  await withMcp(async (call) => {
    const files = async (args) =>
      (await call('search_docs', args)).map((p) => p.file)
    assert.equal(
      (await files({ query: 'KedaScaledObjectErrors' }))[0],
      keda + 'KedaScaledObjectErrors.md',
    )
    assert.equal(
      (await files({ query: 'keda_scaler_detail_errors_total' }))[0],
      keda + 'KedaScalerErrors.md',
    )
    assert.ok(
      (await files({ query: 'KEDA not scaling' }))
        .slice(0, 5)
        .some((f) => f.startsWith(keda) && !f.endsWith('README.md')),
    )
    // One runbook, two levels: either filter finds it.
    const cert = 'docs/runbooks/envoy-gateway/EdgeCertExpiry.md'
    for (const severity of ['warning', 'critical'])
      assert.equal(
        (await files({ query: 'EdgeCertExpiry', severity }))[0],
        cert,
      )
    assert.deepEqual(
      (await call('search_docs', { query: 'Watchdog', type: 'runbook' }))[0]
        .severity,
      [],
    )
    // History is left out until it is asked for.
    const kong =
      'docs/decisions/adr/ADR-003-jwt-validation-in-services-not-kong/README.md'
    assert.ok(
      !(await files({ query: 'ADR-003 JWT validation in services' })).includes(
        kong,
      ),
    )
    assert.ok(
      (
        await files({
          query: 'ADR-003 JWT validation in services',
          status: 'superseded',
        })
      ).includes(kong),
    )
    assert.ok(
      (
        await files({
          query: 'ADR-003 JWT validation in services',
          includeHistorical: true,
        })
      ).includes(kong),
    )
    for (const hit of await call('search_docs', {
      query: 'alert',
      status: 'active',
    }))
      assert.equal(hit.lifecycle, 'active')
    assert.ok(
      !(await call('search_docs', { query: 'template' })).some(
        (p) => p.type === 'template',
      ),
    )
  })
})

test('MCP reads one section and cites file, anchor, status and revision', async () => {
  await withMcp(async (call) => {
    const file = keda + 'KedaScaledObjectErrors.md'
    const part = await call('read_doc', { file, section: 'diagnosis' })
    assert.ok(part.markdown.startsWith('## Diagnosis'))
    assert.ok(part.markdown.includes('### kubectl / logs'))
    assert.ok(!part.markdown.includes('## Mitigation'))
    assert.equal(part.markdown.match(/^```/gm).length % 2, 0)
    assert.ok(
      part.markdown.includes('rate(keda_scaled_object_errors_total[5m])) > 0'),
    )
    assert.equal(part.source.file, file)
    assert.equal(part.source.anchor, '#diagnosis')
    assert.equal(part.source.status, 'active')
    assert.equal(part.source.revision, origin.ref)
    assert.equal(part.source.fingerprint, origin.fingerprint)
    assert.match(
      part.source.url,
      /^https:\/\/.+\/KedaScaledObjectErrors\/#diagnosis$/,
    )
    assert.ok(!JSON.stringify(part).includes('verified'))
    // The same bytes the site serves as raw Markdown.
    assert.ok(fs.readFileSync(file, 'utf8').includes(part.markdown))
    // No status on the page: unknown, never active.
    const quiet = json('.generated/catalog.json').find(
      (p) => p.type === 'runbook' && !p.status,
    )
    assert.equal(
      (await call('read_doc', { file: quiet.file })).source.status,
      'unknown',
    )
    const view = await call('read_doc', {
      file: 'docs/databases/clickhouse/playground.md',
      section: 'the-trace_id-materialized-view',
    })
    assert.match(view.markdown, /^### The .?trace_id.? materialized view/)
    // An anchor from before a heading was renamed still answers.
    const renamed = await call('read_doc', {
      file: 'docs/ai/mcp-servers-connect.md',
      section: 'crush',
    })
    assert.equal(renamed.section, 'vs-code-or-cursor')
  })
})

test('One classification feeds pages, catalog, llms.txt and headers', () => {
  const catalog = json('.generated/catalog.json')
  const by = new Map(catalog.map((p) => [p.file, p]))
  const hub = by.get('docs/platform/README.md')
  assert.equal(hub.type, 'hub')
  assert.equal(hub.kind, 'Hub')
  // A README that has no type yet is still an index.
  assert.equal(classify({}, 'docs/example/README.md').kind, 'Index')
  const generated = record(
    'docs/observability/instrumentation/event-catalog.generated.md',
  )
  assert.equal(generated.kind, 'Generated')
  assert.equal(generated.title, 'Event catalog')
  assert.ok(!generated.summary.startsWith('|'))
  const chapter = by.get(
    'docs/databases/postgresql/internals/04-wal-and-checkpoints.md',
  )
  assert.equal(chapter.kind, 'Chapter')
  const kong = record(
    'docs/decisions/adr/ADR-003-jwt-validation-in-services-not-kong/README.md',
  )
  assert.ok(
    kong.historical &&
      kong.replacement.endsWith('/ADR-006-rs256-jwt-kong-edge-auth/'),
  )
  const split = record('docs/decisions/rfc/RFC-0002/README.md')
  assert.deepEqual(
    split.replacements.map((r) => r.title.slice(0, 8)),
    ['RFC-0020', 'RFC-0006'],
  )
  assert.equal(
    record('docs/decisions/adr/ADR-083-documentation-steward/README.md')
      .replacement,
    undefined,
  )
  assert.equal(
    record('docs/runbooks/clickhouse/ClickHouseOtelTTLLagging.md').summaryFrom,
    'Meaning',
  )
  for (const p of catalog) {
    assert.ok(!p.summary.startsWith('---'), p.file)
    assert.ok(!/^(type|status|severity): /.test(p.summary), p.file)
  }
  // Links written in frontmatter are edges, resolved from the page.
  const links = (file) => record(file).links
  assert.ok(
    links(
      'docs/decisions/adr/ADR-054-temporal-worker-controller/README.md',
    ).some((f) => f.includes('/rfc/RFC-0026/')),
  )
  const adr2 = catalog.find((p) => p.file.includes('/adr/ADR-002-'))
  assert.ok(links(adr2.file).some((f) => f.includes('/adr/ADR-030-')))
  for (const p of catalog)
    assert.equal(new Set(links(p.file)).size, links(p.file).length, p.file)
  assert.match(
    record('docs/services/communication.md').html,
    /<img src="\/raw\/docs\/[^"]+\.svg"/,
  )

  const llms = fs.readFileSync('dist/client/llms.txt', 'utf8')
  const site = json('knowledge/site.json').url
  for (const line of llms.split('\n').filter((l) => l.startsWith('- [')))
    assert.ok(line.includes('](' + site + '/raw/docs/'), line)
  assert.ok(!/^## .+\n\n## /m.test(llms))
  assert.ok(!llms.includes('_templates'))
  assert.ok(
    Buffer.from(llms, 'utf8').toString('utf8') === llms && llms.includes('·'),
  )
  const headers = fs.readFileSync('dist/client/_headers', 'utf8')
  assert.match(
    headers,
    /\/llms\.txt\n  Content-Type: text\/plain; charset=utf-8/,
  )
  assert.match(
    headers,
    /\/raw\/\*\.md\n  Content-Type: text\/markdown; charset=utf-8/,
  )
  assert.ok(!/\/raw\/\*\n/.test(headers))
  assert.ok(headers.split('\n\n').length <= 100)
})

test('Renamed anchors and the source revision are on record', () => {
  const moved = json('knowledge/redirects.json')
  for (const [file, anchors] of Object.entries(moved.anchors)) {
    const page = record(file)
    for (const [from, to] of Object.entries(anchors)) {
      assert.ok(
        page.headings.some((h) => h.id === to),
        file + '#' + to,
      )
      assert.ok(!page.headings.some((h) => h.id === from), file + '#' + from)
      assert.equal(page.aliases[from], to)
    }
  }
  // The docs are this repository's; links out of them go to the platform's.
  assert.ok(!fs.existsSync('knowledge/source.json'))
  const known = json('knowledge/repos.json')
  assert.match(known.repos[known.default].url, /homelab$/)
  assert.ok(!fs.existsSync('knowledge/platform.json'))
  assert.match(origin.fingerprint, /^[0-9a-f]{16}$/)
  assert.equal(typeof origin.uncommitted, 'boolean')
})

test('Production pages hide links that only work on this machine', () => {
  const home = fs.readFileSync('dist/client/index.html', 'utf8')
  const guide = fs.readFileSync(
    'dist/client/docs/networking/envoy-gateway/index.html',
    'utf8',
  )
  for (const html of [home, guide]) {
    const nav = html.split('<nav')[1].split('</nav>')[0]
    assert.ok(nav.includes('href="/graph/"'))
    assert.ok(!nav.includes('/knowledge/') && !nav.includes('/timeline/'))
  }
  assert.match(home, /href="\/docs\/">All modules/)
  assert.ok(!/All <!-- -->\d+<!-- --> pages|All \d+ pages/.test(home))
  assert.match(
    fs.readFileSync('dist/client/knowledge/index.html', 'utf8'),
    /only available in the local development server/,
  )
  const cert = fs.readFileSync(
    'dist/client/docs/runbooks/envoy-gateway/EdgeCertExpiry/index.html',
    'utf8',
  )
  assert.match(cert, /data-tag="severity" data-value="warning"/)
  assert.match(cert, /data-tag="severity" data-value="critical"/)
  const watchdog = fs.readFileSync(
    'dist/client/docs/runbooks/observability/Watchdog/index.html',
    'utf8',
  )
  assert.ok(!watchdog.includes('data-tag="severity"'))
  for (const name of fs.readdirSync('dist/client/assets'))
    assert.ok(
      !/\/Users\/|\/home\/[a-z]/.test(
        fs.readFileSync('dist/client/assets/' + name, 'utf8'),
      ),
      name,
    )
})

// A small docs tree indexed the way a project's working tree is, so a rule
// can be tested without a page of the real docs having to show it.
function indexed(pages) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-index-'))
  fs.mkdirSync(dir + '/knowledge')
  for (const name of fs.readdirSync('knowledge'))
    if (name.endsWith('.json'))
      fs.copyFileSync('knowledge/' + name, dir + '/knowledge/' + name)
  fs.writeFileSync(
    dir + '/knowledge/redirects.json',
    '{"pages":{},"anchors":{}}',
  )
  fs.writeFileSync(
    dir + '/knowledge/source.json',
    JSON.stringify({
      ref: '0'.repeat(40),
      branch: 'test',
      uncommitted: false,
      fingerprint: '',
      tree: 'working tree',
    }),
  )
  for (const [file, text] of Object.entries(pages)) {
    fs.mkdirSync(path.dirname(dir + '/' + file), { recursive: true })
    fs.writeFileSync(dir + '/' + file, text)
  }
  const summary = execFileSync(
    process.execPath,
    [path.resolve('scripts/index.mjs')],
    { cwd: dir, encoding: 'utf8' },
  )
  const read = (name) => fs.readFileSync(dir + '/.generated/' + name, 'utf8')
  return {
    summary,
    read,
    json: (name) => JSON.parse(read(name)),
    done: () => fs.rmSync(dir, { recursive: true, force: true }),
  }
}
test('The real docs have no unresolved link', () => {
  assert.deepEqual(json('.generated/link-report.json').unresolved, [])
})
test('A repo: link goes to the named repository, and an unknown name is unresolved', () => {
  const known = json('knowledge/repos.json')
  const { url, ref } = known.repos[known.default]
  const page =
    '# Links\n\n[lines](repo:homelab/kubernetes/infra/x.yaml#L10-L20)\n' +
    '[slash](repo:homelab/kubernetes/infra/) [bare](repo:homelab/scripts)\n' +
    '[top](repo:homelab) [relative](../../kubernetes/y.yaml)\n' +
    '[unknown](repo:nowhere/x.yaml)\n'
  const built = indexed({ 'docs/platform/links.md': page })
  try {
    const html = built.read('articles/platform~links.md.html')
    const base = url + '/'
    for (const href of [
      base + 'blob/' + ref + '/kubernetes/infra/x.yaml#L10-L20',
      base + 'tree/' + ref + '/kubernetes/infra',
      base + 'tree/' + ref + '/scripts',
      base + 'tree/' + ref,
      base + 'blob/' + ref + '/kubernetes/y.yaml',
    ])
      assert.ok(html.includes('<a href="' + href + '">'), href)
    assert.ok(!html.includes('repo:'))
    assert.ok(!html.includes('nowhere'))
    const report = built.json('link-report.json')
    assert.deepEqual(report.unresolved, [
      'docs/platform/links.md -> repo:nowhere/x.yaml',
    ])
    assert.deepEqual(report.outside, [
      'docs/platform/links.md -> kubernetes/y.yaml',
    ])
    assert.match(built.summary, /unresolved: 1/)
    // The source of a page is served as it was written.
    assert.equal(built.read('public/raw/docs/platform/links.md'), page)
  } finally {
    built.done()
  }
})
test('verified is carried only for a page that has the key', () => {
  const page = (title, line) =>
    '---\nsummary: "' +
    title +
    ' is a page about the platform."\n' +
    line +
    'owner: someone\n---\n\n# ' +
    title +
    '\n'
  const built = indexed({
    'docs/platform/legacy.md': page('Legacy', ''),
    'docs/platform/quoted.md': page('Quoted', 'verified: ""\n'),
    'docs/platform/bare.md': page('Bare', 'verified:\n'),
    'docs/platform/done.md': page(
      'Done',
      'verified: "2026-12-25 homelab@6a999fe3"\n',
    ),
  })
  try {
    const of = (list) =>
      Object.fromEntries(list.map((p) => [p.file.split('/').pop(), p.verified]))
    const expected = {
      'bare.md': '',
      'done.md': '2026-12-25 homelab@6a999fe3',
      'legacy.md': undefined,
      'quoted.md': '',
    }
    for (const name of ['catalog.json', 'nav.json'])
      assert.deepEqual(of(built.json(name)), expected, name)
    assert.ok(!('verified' in built.json('meta/platform~legacy.md.json')))
    assert.match(built.summary, /unverified: 2/)
    // Shown in the strip above the page, so not again under Page details.
    assert.deepEqual(
      built.json('meta/platform~done.md.json').facts.map((f) => f.label),
      ['Owner'],
    )
  } finally {
    built.done()
  }
})

test('Learning paths stay separate from lab fixtures and operations', () => {
  const platform = json('.generated/navigation.json')[0].topics.find(
    (t) => t.key === 'platform',
  )
  assert.deepEqual(
    platform.groups.filter((g) => g.numbered).map((g) => g.key),
    ['chapters', 'labs'],
  )
  const [chapters] = platform.groups
  const labs = platform.groups.at(-1)
  assert.deepEqual(
    chapters.items.map((p) => p.label),
    ['Request path', 'How Flux orders changes', 'Application delivery'],
  )
  assert.equal(labs.key, 'labs')
  assert.ok(labs.numbered)
  const removed = 'docs/platform/seed-data.md'
  for (const f of [
    'navigation.json',
    'catalog.json',
    'public/search.json',
    'public/llms.txt',
  ])
    assert.ok(!fs.readFileSync('.generated/' + f, 'utf8').includes(removed), f)
  assert.ok(!fs.existsSync('dist/client/raw/' + removed))
  assert.ok(!fs.existsSync('dist/client/docs/platform/seed-data/index.html'))
  for (const from of [
    '/docs/platform/seed-data/',
    '/guides/platform/seed-data/',
    '/raw/' + removed,
  ])
    assert.ok(
      land(rules(), from).endsWith('/local-stack/docs/e2e-seed-data.md'),
      from,
    )
})

test('Standalone labs close each module and share chapter navigation and progress', () => {
  const topics = json('.generated/navigation.json')[0].topics
  const sections = topics.flatMap((t) => [t, ...(t.parts ?? [])])
  const seen = new Set()
  for (const { groups, key, overview } of sections) {
    const labs = groups.find((g) => g.key === 'labs')
    if (!labs) continue
    seen.add(key)
    assert.equal(groups.at(-1), labs)
    assert.ok(labs.numbered && labs.items.length > 0)
    const chapter = groups.find((g) => g.numbered && g !== labs)
    const first = labs.items[0]
    const read = (item) =>
      fs.readFileSync('dist/client' + item.url + 'index.html', 'utf8')
    const sidebar = read(first).split('<aside')[1].split('</aside>')[0]
    assert.ok(sidebar.includes('Hands-on labs reading progress'), key)
    if (chapter) {
      assert.ok(sidebar.includes(chapter.name + ' reading progress'), key)
      const last = chapter.items.at(-1)
      const pager = (p) => read(p).split('class="pager"')[1].split('</div>')[0]
      assert.ok(pager(last).includes(first.url))
      assert.ok(pager(first).includes(last.url))
    }
    assert.ok(read(overview).includes(labs.items.at(-1).url))
  }
  for (const key of ['platform', 'clickhouse', 'observability', 'workflows'])
    assert.ok(seen.has(key))
})

test('Agent entry points resolve directly in this checkout', () => {
  const text = fs.readFileSync('MEMORY.md', 'utf8')
  for (const [, file] of text.matchAll(/\]\((docs\/[^)#]+)(?:#[^)]*)?\)/g))
    assert.ok(fs.existsSync(file), file)
})

test('Every related navigation link has a rendered landing page', () => {
  const shelves = JSON.parse(fs.readFileSync('.generated/navigation.json'))
  for (const shelf of shelves)
    for (const topic of shelf.topics)
      for (const item of [topic, ...(topic.parts ?? [])])
        for (const { url } of item.related ?? [])
          assert.ok(fs.existsSync('dist/client' + url + 'index.html'), url)
})

test('Homepage cards count every document in their own URL subtree', () => {
  const html = fs.readFileSync('dist/client/index.html', 'utf8')
  const pages = JSON.parse(fs.readFileSync('.generated/catalog.json'))
  const grid = html.split('<div class="grid">')[1].split('</div>')[0]
  const cards = [
    ...grid.matchAll(
      /<a href="(\/docs\/[^"]+\/)">((?:(?!<\/a>)[\s\S])*?)<\/a>/g,
    ),
  ]
  assert.ok(cards.some(([, url]) => url === '/docs/databases/postgresql/'))
  for (const [, url, body] of cards) {
    const actual = body.replace(/<[^>]*>/g, '').match(/(\d+) pages/)
    assert.ok(actual, url)
    const count = pages.filter((p) => p.url.startsWith(url)).length
    assert.ok(count > 0, url)
    assert.equal(Number(actual[1]), count, url)
  }
})

test('Module menus hold every page once and no contributor notes', () => {
  const topics = json('.generated/navigation.json')[0].topics
  for (const topic of topics) {
    for (const section of [topic, ...(topic.parts ?? [])]) {
      const html = fs.readFileSync(
        'dist/client' + section.overview.url + 'index.html',
        'utf8',
      )
      const sidebar = html.split('<aside')[1].split('</aside>')[0]
      assert.ok(!sidebar.includes('For contributors'), section.key)
      for (const group of section.groups)
        for (const item of [group.lead, ...group.items].filter(Boolean))
          assert.equal(
            sidebar.split('href="' + item.url + '"').length,
            2,
            item.file,
          )
    }
  }
})

test('A module links a page that another module owns, after its chapters', () => {
  const topics = json('.generated/navigation.json')[0].topics
  const obs = topics.find((t) => t.key === 'observability')
  assert.deepEqual(
    obs.links.map((x) => [x.label, x.url]),
    [['Investigate with an assistant', '/docs/ai/investigate-an-incident/']],
  )
  const files = obs.groups.flatMap((g) => g.items.map((x) => x.file))
  assert.ok(!files.includes(obs.links[0].file))
  const sidebar = fs
    .readFileSync('dist/client/docs/observability/index.html', 'utf8')
    .split('<aside')[1]
    .split('</aside>')[0]
  const at = (url) => sidebar.indexOf('href="' + url + '"')
  assert.ok(at('/docs/observability/alerting/') < at(obs.links[0].url))
  assert.ok(at(obs.links[0].url) > 0)
})

test('Reliability is part of Observability and its old addresses move on', () => {
  const topics = json('.generated/navigation.json')[0].topics
  assert.ok(!topics.some((t) => t.key === 'reliability'))
  for (const [from, to] of [
    ['/docs/reliability/', '/docs/observability/'],
    ['/docs/reliability/slo/', '/docs/observability/slo/'],
    ['/guides/reliability/slo/', '/docs/observability/slo/'],
    ['/docs/reliability/k6/', '/docs/ci-cd/k6/'],
  ])
    assert.equal(land(rules(), from), to)
})

test('A page that left the site sends its old addresses to homelab', () => {
  const to =
    'https://github.com/duynhlab/homelab/blob/main/docs/operations/kind-e2e-audit.md'
  for (const from of [
    '/docs/reliability/kind-e2e-audit/',
    '/guides/reliability/kind-e2e-audit/',
    '/docs/platform/kind-e2e-audit/',
  ])
    assert.equal(land(rules(), from), to)
})

test('Module overviews open with a question and follow the menu order', () => {
  const topics = json('.generated/navigation.json')[0].topics
  assert.equal(topics.length, 9)
  for (const topic of topics) {
    const md = fs.readFileSync(topic.overview.file, 'utf8')
    assert.ok(md.includes('# ' + topic.name + '\n'), topic.key)
    assert.ok(md.split('## ')[0].includes('?'), topic.key)
    assert.ok(md.includes('## Reference\n'), topic.key)
    for (const group of topic.groups.filter((g) => g.numbered)) {
      const section = md.split('## ' + group.name + '\n')[1].split('\n## ')[0]
      const links = [...section.matchAll(/^\d+\. \[([^\]]+)\]\(([^)#]+)\)/gm)]
      assert.deepEqual(
        links.map(([, label, file]) => [label, path.join(path.dirname(topic.overview.file), file)]),
        group.items.map((p) => [p.label, p.file]),
        topic.key,
      )
      if (group.key === 'labs') assert.ok(md.endsWith(section))
    }
  }
})

test('The PostgreSQL overview owns the reading path and the reader has a compact header', () => {
  const pg = json('.generated/navigation.json')[0].topics
    .find((t) => t.key === 'databases').parts.find((s) => s.key === 'postgresql')
  const track = pg.groups.find((g) => g.key === 'internals')
  assert.ok(!track.lead)
  const html = fs.readFileSync('dist/client' + track.items[4].url + 'index.html', 'utf8')
  const crumb = html.split('class="crumb">')[1].split('</div>')[0]
  assert.ok(crumb.includes('PostgreSQL') && !crumb.includes('Chapters'))
  assert.ok(!html.split('<article>')[0].includes('data-value="chapter"'))
  const map = html.split('class="mini-map">')[1].split('</svg>')[0]
  assert.equal((map.match(/<text /g) || []).length, 2)
})

test('Reference groups preserve the stack inventory and hold no audit', () => {
  const obs = json('.generated/navigation.json')[0].topics.find((t) => t.key === 'observability')
  const groups = obs.groups.filter((g) => g.key.startsWith('ref-'))
  assert.equal(groups.length, 8)
  const refs = groups.flatMap((g) => g.items)
  assert.ok(refs.some((x) => x.file === 'docs/observability/stack.md'))
  assert.ok(refs.some((x) => x.label === 'PromQL guide'))
  assert.ok(!refs.some((x) => x.file.includes('/audits/')))
  const stack = fs.readFileSync('docs/observability/stack.md', 'utf8')
  assert.ok(stack.includes('## Component inventory'))
  assert.ok(stack.includes('## Verify telemetry'))
  assert.ok(!fs.readFileSync(obs.overview.file, 'utf8').includes('kubectl port-forward'))
})
