import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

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
    assert.equal(result[0].file, 'docs/platform/envoy-gateway.md')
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
    assert.equal(alert.severity, 'critical')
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
    assert.ok(long.some((p) => p.section))
    assert.match(
      await call('read_doc', { file: '../package.json' }),
      /Unknown file/,
    )
    assert.ok(
      (
        await client.readResource({ uri: 'kb://guides' })
      ).contents[0].text.includes('Envoy'),
    )
  } finally {
    await client.close()
  }
})

test('Navigation resolves to canonical URLs with ordered chapters', () => {
  const modules = JSON.parse(fs.readFileSync('.generated/navigation.json'))
  assert.equal(new Set(modules.map((m) => m.name)).size, modules.length)
  assert.equal(modules[2].chapters.length, 14)
  assert.equal(modules[8].chapters.length, 12)
  assert.match(modules[2].chapters[3].url, /04-wal-and-checkpoints/)
  for (const m of modules) {
    const all = [m.overview, ...m.chapters, ...m.operations]
    assert.equal(new Set(all.map((x) => x.file)).size, all.length)
    for (const p of all)
      assert.ok(fs.existsSync('dist/client' + p.url + 'index.html'), p.file)
  }
})

test('Reading pages expose linked one-hop nodes, full map and module progress', () => {
  const html = fs.readFileSync(
    'dist/client/guides/platform/envoy-gateway/index.html',
    'utf8',
  )
  const rail = html
    .split('class="mini-map"')[1]
    .split('</svg></div>')[0]
    .split('class="mini-caption"')[0]
  const urls = [...rail.matchAll(/href="(\/guides\/[^"]+)"/g)].map(
    (match) => match[1],
  )
  assert.equal(new Set(urls).size, 14)
  for (const url of urls)
    assert.ok(fs.existsSync('dist/client' + url + 'index.html'), url)
  assert.match(rail, /\/graph\/\?file=docs%2Fplatform%2Fenvoy-gateway.md/)
  assert.match(html, /<progress /)
  assert.match(html, /Mark as read/)
})
test('Diagrams are drawn at build time and no diagram runtime is shipped', () => {
  const html = fs.readFileSync(
    'dist/client/guides/platform/envoy-gateway/index.html',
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
  assert.ok(drawn > 400)
})

test('Pages carry frontmatter as data and diagram images, not their sources', () => {
  const page = (name) =>
    JSON.parse(fs.readFileSync('.generated/pages/' + name + '.json'))
  const adr = page('proposals~adr~ADR-055-keda-worker-autoscaling~README.md')
  assert.equal(adr.tags.type, 'adr')
  assert.equal(adr.tags.status, 'accepted')
  assert.ok(
    adr.facts.some((f) => f.label === 'Scope' && f.html.includes('<a ')),
  )
  assert.ok(!adr.html.includes('Decision date'))
  const diagrams = page('architecture~api~README.md')
  assert.match(
    diagrams.html,
    /<img src="\/raw\/docs\/architecture\/api\/platform-api\.svg"/,
  )
  assert.ok(
    fs.existsSync('dist/client/raw/docs/architecture/api/platform-api.svg'),
  )
  assert.ok(
    !fs.existsSync('dist/client/raw/docs/architecture/api/platform-api.drawio'),
  )
  const html = fs.readFileSync(
    'dist/client/guides/observability/runbooks/clickhouse/ClickHouseDiskCritical/index.html',
    'utf8',
  )
  assert.match(html, /data-tag="severity" data-value="critical"/)
  assert.match(html, /Page details/)
  assert.ok(fs.statSync('dist/client/search.json').size < 4_000_000)
  const { ref } = JSON.parse(fs.readFileSync('knowledge/source.json'))
  assert.match(ref, /^[0-9a-f]{40}$/)
})
