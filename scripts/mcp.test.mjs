import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const client = new Client({ name: 'mcp-test', version: '1' })
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['scripts/mcp.mjs'],
  }),
)
test.after(() => client.close())
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args })
  return { ...result, data: JSON.parse(result.content[0].text) }
}

test('The server says what it covers before any tool schema is loaded', () => {
  const text = client.getInstructions()
  assert.match(text, /search_docs/)
  assert.match(text, /never.*live state/i)
  assert.match(text, /[0-9a-f]{12}/)
  assert.ok(text.length < 900)
})
test('Read tools are titled and marked read-only and closed-world', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'list_docs',
    'read_doc',
    'related_docs',
    'search_docs',
  ])
  for (const tool of tools) {
    assert.ok(tool.title, tool.name)
    assert.equal(tool.annotations.readOnlyHint, true, tool.name)
    assert.equal(tool.annotations.openWorldHint, false, tool.name)
  }
  const types = tools.find((t) => t.name === 'search_docs').inputSchema
    .properties.type.description
  for (const type of ['runbook', 'adr', 'how-to', 'explanation'])
    assert.ok(types.includes(type), type)
})
test('A type filter the catalog holds returns pages', async () => {
  const { data } = await call('search_docs', { query: 'envoy', type: 'adr' })
  assert.ok(data.length > 0)
  assert.ok(data.every((hit) => hit.type === 'adr'))
})
test('An offset past the end is an error that names the length', async () => {
  const result = await call('read_doc', {
    file: 'docs/reliability/k6.md',
    offset: 10_000_000,
  })
  assert.equal(result.isError, true)
  assert.ok(result.data.length > 0)
  const last = await call('read_doc', { file: 'docs/reliability/k6.md' })
  assert.equal(last.isError, undefined)
})
test('The index resource is a short list of areas, not every page', async () => {
  const { contents } = await client.readResource({ uri: 'kb://guides' })
  const text = contents[0].text
  assert.ok(text.length < 6000, String(text.length))
  assert.match(text, /observability/)
  assert.match(text, /search_docs/)
})
test('Nothing imports the v1 SDK', () => {
  let found = ''
  try {
    found = execFileSync(
      'grep',
      ['-rl', '@modelcontextprotocol/sdk', 'scripts', 'src', 'package.json'],
      { encoding: 'utf8' },
    )
  } catch {}
  assert.deepEqual(
    found.split('\n').filter((f) => f && !f.endsWith('mcp.test.mjs')),
    [],
  )
})
test('search_docs and related_docs declare and return structured results', async () => {
  const { tools } = await client.listTools()
  for (const name of ['search_docs', 'related_docs'])
    assert.ok(tools.find((t) => t.name === name).outputSchema, name)
  assert.equal(tools.find((t) => t.name === 'read_doc').outputSchema, undefined)
  const found = await client.callTool({
    name: 'search_docs',
    arguments: { query: 'edge exposure' },
  })
  const hits = found.structuredContent.result ?? found.structuredContent
  assert.deepEqual(hits, JSON.parse(found.content[0].text))
  assert.equal(hits[0].area, 'services')
  assert.ok(hits.every((hit) => !('section' in hit)))
  const related = await client.callTool({
    name: 'related_docs',
    arguments: { file: hits[0].file },
  })
  assert.ok(Array.isArray(related.structuredContent.linkedFrom))
  const unknown = await client.callTool({
    name: 'related_docs',
    arguments: { file: 'docs/nope.md' },
  })
  assert.equal(unknown.isError, true)
})
// One request and one answer on a fresh process, with no handshake first.
const raw = (message) =>
  JSON.parse(
    execFileSync(process.execPath, ['scripts/mcp.mjs'], {
      input: JSON.stringify(message) + '\n',
      encoding: 'utf8',
    })
      .trim()
      .split('\n')[0],
  )
const modern = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'mcp-test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
}
test('A 2026-07-28 client discovers the server without a handshake', () => {
  const { result, error } = raw({
    jsonrpc: '2.0',
    id: 1,
    method: 'server/discover',
    params: { _meta: modern },
  })
  assert.equal(error, undefined)
  assert.ok(result.supportedVersions.includes('2026-07-28'))
  assert.match(result.instructions, /search_docs/)
})
test('A 2026-07-28 call answers with a complete result', () => {
  const { result, error } = raw({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'search_docs',
      arguments: { query: 'envoy gateway' },
      _meta: modern,
    },
  })
  assert.equal(error, undefined)
  assert.equal(result.resultType, 'complete')
  assert.ok(JSON.parse(result.content[0].text).length)
})
test('Every answer names the ref and branch it was read from', async () => {
  const source = JSON.parse(fs.readFileSync('.generated/source.json', 'utf8'))
  assert.ok(client.getInstructions().includes(source.branch))
  const { data } = await call('search_docs', { query: 'envoy gateway' })
  assert.equal(data[0].revision, source.ref)
  assert.equal(data[0].branch, source.branch)
  const page = await call('read_doc', { file: data[0].file })
  assert.equal(page.data.source.branch, source.branch)
  assert.equal(page.data.source.tree, 'snapshot')
  const related = await call('related_docs', { file: data[0].file })
  assert.deepEqual(related.data.source, {
    ref: source.ref,
    branch: source.branch,
    tree: 'snapshot',
  })
})
test('--docs answers from the docs of a checkout, not from the snapshot', async () => {
  // A checkout with the snapshot's pages and one page it does not hold.
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tree-'))
  const git = (...args) => execFileSync('git', ['-C', repo, ...args])
  fs.cpSync('docs', repo + '/docs', { recursive: true })
  fs.writeFileSync(
    repo + '/docs/platform/zebra-crossing.md',
    '---\nsummary: Zebra crossings carry the quokka parade across the platform.\n---\n\n# Zebra crossing\n\n## Quokka parade\n\nOnly here.\n',
  )
  git('init', '-q', '-b', 'feature/quokka')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  const tree = new Client({ name: 'mcp-test', version: '1' })
  await tree.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs', '--docs', repo + '/docs'],
      env: { ...process.env, DUYNHLAB_KB_HOME: repo + '/home' },
    }),
  )
  try {
    assert.match(tree.getInstructions(), /working tree.*feature\/quokka/)
    const found = await tree.callTool({
      name: 'search_docs',
      arguments: { query: 'quokka parade' },
    })
    const [hit] = JSON.parse(found.content[0].text)
    assert.equal(hit.file, 'docs/platform/zebra-crossing.md')
    assert.equal(hit.branch, 'feature/quokka')
    const page = await tree.callTool({
      name: 'read_doc',
      arguments: { file: hit.file, section: 'quokka-parade' },
    })
    const read = JSON.parse(page.content[0].text)
    assert.match(read.markdown, /Only here/)
    assert.equal(read.source.tree, 'working tree')
  } finally {
    await tree.close()
    fs.rmSync(repo, { recursive: true, force: true })
  }
})
test('--here takes the project and its docs from the directory the client started in', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-here-'))
  const git = (...args) => execFileSync('git', ['-C', repo, ...args])
  fs.cpSync('docs', repo + '/docs', { recursive: true })
  fs.writeFileSync(
    repo + '/docs/platform/zebra-crossing.md',
    '---\nsummary: Zebra crossings carry the quokka parade across the platform.\n---\n\n# Zebra crossing\n',
  )
  // A branch may not hold a page the site's chapter order names.
  fs.rmSync(repo + '/docs/platform/setup.md')
  git('init', '-q', '-b', 'feature/here')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-home-'))
  const start = async (env) => {
    const c = new Client({ name: 'mcp-test', version: '1' })
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['scripts/mcp.mjs', '--here', '--auto'],
        env: { ...process.env, HOME: home, DUYNHLAB_KB_HOME: home, ...env },
      }),
    )
    return c
  }
  const here = await start({ CLAUDE_PROJECT_DIR: repo })
  // A directory without docs/ still gets the memory tools, on the snapshot.
  fs.mkdirSync(home + '/project')
  const bare = await start({ CLAUDE_PROJECT_DIR: home + '/project' })
  try {
    assert.match(here.getInstructions(), /working tree.*feature\/here/)
    const names = (await here.listTools()).tools.map((t) => t.name)
    assert.ok(names.includes('finish_task'), names.join())
    assert.match(bare.getInstructions(), /snapshot/)
    assert.ok(
      (await bare.listTools()).tools.some((t) => t.name === 'recall_lessons'),
    )
  } finally {
    await here.close()
    await bare.close()
    fs.rmSync(repo, { recursive: true, force: true })
    fs.rmSync(home, { recursive: true, force: true })
  }
})
test('--docs falls back to the snapshot and says why when the docs do not index', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tree-'))
  fs.mkdirSync(repo + '/docs/platform', { recursive: true })
  fs.writeFileSync(
    repo + '/docs/platform/bad.md',
    '---\ntype: runbook\nstatus: no such status\n---\n\n# Bad\n',
  )
  const tree = new Client({ name: 'mcp-test', version: '1' })
  await tree.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs', '--docs', repo + '/docs'],
      env: { ...process.env, DUYNHLAB_KB_HOME: repo + '/home' },
    }),
  )
  try {
    assert.match(tree.getInstructions(), /snapshot/)
    assert.match(tree.getInstructions(), /could not be indexed/)
  } finally {
    await tree.close()
    fs.rmSync(repo, { recursive: true, force: true })
  }
})

test('A page opens by alert name, record number, site address or old path', async () => {
  const read = async (file) =>
    JSON.parse(
      (await client.callTool({ name: 'read_doc', arguments: { file } }))
        .content[0].text,
    ).file
  const alert = 'docs/runbooks/postgresql/CNPGClusterHACritical.md'
  assert.equal(await read('CNPGClusterHACritical'), alert)
  assert.equal(
    await read('/docs/runbooks/postgresql/CNPGClusterHACritical/'),
    alert,
  )
  assert.equal(
    await read(
      'docs/observability/runbooks/postgresql/CNPGClusterHACritical.md',
    ),
    alert,
  )
  assert.ok((await read('ADR-089')).startsWith('docs/decisions/adr/ADR-089-'))
  assert.equal(
    await read('postgresql/poolers'),
    'docs/databases/postgresql/poolers.md',
  )
  const unknown = await client.callTool({
    name: 'read_doc',
    arguments: { file: 'NoSuchAlert' },
  })
  assert.ok(unknown.isError)
})
test('search_docs filters by shelf and topic, and list_docs shows a folder', async () => {
  const call = async (name, args) =>
    JSON.parse(
      (await client.callTool({ name, arguments: args })).content[0].text,
    )
  const hits = await call('search_docs', {
    query: 'replication',
    shelf: 'runbooks',
    topic: 'postgresql',
  })
  assert.ok(hits.length)
  for (const hit of hits) {
    assert.equal(hit.shelf, 'runbooks')
    assert.equal(hit.topic, 'postgresql')
  }
  const pg = await call('search_docs', {
    query: 'checkpoint',
    topic: 'databases',
    part: 'postgresql',
  })
  assert.ok(pg.length)
  for (const hit of pg) assert.equal(hit.part, 'postgresql')
  const top = await call('list_docs', {})
  assert.ok(top.folders.some((f) => f.path === 'runbooks'))
  const folder = await call('list_docs', { path: 'runbooks/keda' })
  assert.ok(
    folder.pages.some((p) => p.file.endsWith('/KedaScaledObjectErrors.md')),
  )
})
test('verified filters search_docs and list_docs, and a repo: link reads as written', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tree-'))
  const page = (title, line, text = '') =>
    '---\nsummary: "' +
    title +
    ' carries the quokka parade."\n' +
    line +
    '---\n\n# ' +
    title +
    '\n' +
    text
  const pages = {
    'platform/legacy.md': page('Legacy', ''),
    'platform/open.md': page(
      'Open',
      'verified: ""\n',
      '\n[manifest](repo:homelab/kubernetes/x.yaml#L1-L2)\n',
    ),
    'platform/deep/done.md': page(
      'Done',
      'verified: "2026-12-25 homelab@6a999fe3"\n',
    ),
  }
  for (const [file, text] of Object.entries(pages)) {
    fs.mkdirSync(path.dirname(repo + '/docs/' + file), { recursive: true })
    fs.writeFileSync(repo + '/docs/' + file, text)
  }
  const tree = new Client({ name: 'mcp-test', version: '1' })
  await tree.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs', '--docs', repo + '/docs'],
      env: { ...process.env, DUYNHLAB_KB_HOME: repo + '/home' },
    }),
  )
  const ask = async (name, args) =>
    JSON.parse((await tree.callTool({ name, arguments: args })).content[0].text)
  try {
    assert.match(tree.getInstructions(), /working tree/)
    const files = (hits) => hits.map((p) => p.file).sort()
    const all = await ask('search_docs', { query: 'quokka parade' })
    assert.equal(all.length, 3)
    assert.ok(!('verified' in all.find((p) => p.file.endsWith('legacy.md'))))
    const open = await ask('search_docs', {
      query: 'quokka parade',
      verified: 'no',
    })
    assert.deepEqual(files(open), ['docs/platform/open.md'])
    assert.equal(open[0].verified, '')
    const done = await ask('search_docs', {
      query: 'quokka parade',
      verified: 'yes',
    })
    assert.deepEqual(files(done), ['docs/platform/deep/done.md'])
    assert.equal(done[0].verified, '2026-12-25 homelab@6a999fe3')
    // Without the filter a folder lists its own pages and counts the rest.
    const folder = await ask('list_docs', { path: 'platform' })
    assert.deepEqual(files(folder.pages), [
      'docs/platform/legacy.md',
      'docs/platform/open.md',
    ])
    assert.deepEqual(folder.folders, [{ path: 'platform/deep', pages: 1 }])
    // With it, every matching page under the path, whatever its depth.
    const listed = await ask('list_docs', { verified: 'yes' })
    assert.deepEqual(files(listed.pages), ['docs/platform/deep/done.md'])
    assert.deepEqual(listed.folders, [])
    const unchecked = await ask('list_docs', {
      path: 'platform',
      verified: 'no',
    })
    assert.deepEqual(files(unchecked.pages), ['docs/platform/open.md'])
    assert.equal(unchecked.pages[0].verified, '')
    const read = await ask('read_doc', { file: 'docs/platform/open.md' })
    assert.ok(read.markdown.includes('(repo:homelab/kubernetes/x.yaml#L1-L2)'))
    assert.equal(read.verified, '')
  } finally {
    await tree.close()
    fs.rmSync(repo, { recursive: true, force: true })
  }
})

test('A signpost docs directory uses the indexed knowledge base', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-signpost-'))
  const local = new Client({ name: 'signpost-test', version: '1' })
  try {
    fs.writeFileSync(path.join(root, 'README.md'), '# Signpost')
    fs.writeFileSync(path.join(root, '.kb-use-snapshot'), '')
    await local.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['scripts/mcp.mjs', '--docs', root],
      }),
    )
    assert.match(local.getInstructions(), /the snapshot/)
    const res = await local.callTool({
      name: 'search_docs',
      arguments: { query: 'KEDA not scaling' },
    })
    assert.ok(
      JSON.parse(res.content[0].text)
        .slice(0, 3)
        .some((p) => p.file === 'docs/runbooks/keda/README.md'),
    )
  } finally {
    await local.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
