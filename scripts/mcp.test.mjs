import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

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
    file: 'docs/testing/k6.md',
    offset: 10_000_000,
  })
  assert.equal(result.isError, true)
  assert.ok(result.data.length > 0)
  const last = await call('read_doc', { file: 'docs/testing/k6.md' })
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
  assert.equal(hits[0].area, 'api')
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
