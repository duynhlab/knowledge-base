import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { search, expandIndex } from '../src/search.ts'

const load = (name) => JSON.parse(readFileSync('.generated/' + name + '.json'))
const catalog = load('catalog')
const body = load('fulltext')
const browser = expandIndex(load('public/search'))

const cases = [
  ['kyverno exception', 'security/policy-exceptions'],
  ['policy exception', 'security/policy-exceptions'],
  ['kind e2e audit', 'platform/kind-e2e-audit'],
  ['k6', 'testing/k6'],
  ['alert catalog', 'observability/alerting/alert-catalog'],
  [
    'KedaScaledObjectErrors',
    'observability/runbooks/keda/KedaScaledObjectErrors',
  ],
  ['work tracking labels', 'platform/work-tracking'],
  ['backup restore cnpg', 'databases/runbooks/backup-restore'],
  ['release gate', 'platform/ci-cd/branching-and-release'],
  ['add service ResourceSetInputProvider', 'platform/application-delivery'],
  ['add a service', 'platform/application-delivery'],
  ['wave order', 'platform/setup'],
  ['edge exposure', 'api/api'],
]
for (const [query, path] of cases) {
  test(query, () => {
    for (const [source, results] of [
      ['MCP', search(catalog, query, { scope: 'live' }, body, 8)],
      ['site', search(catalog, query, {}, browser)],
    ]) {
      const rank =
        results.findIndex((p) => p.file === 'docs/' + path + '.md') + 1
      assert.ok(
        rank && rank <= 3,
        source + ' ' + path + ' rank ' + (rank || 'miss'),
      )
    }
  })
}
test('tempo operator excludes Temporal operator', () => {
  const page = {
    ...catalog[0],
    file: 'docs/example.md',
    title: 'Temporal operator',
    summary: '',
    metrics: '',
  }
  assert.deepEqual(search([page], 'tempo operator', { scope: 'all' }), [])
})

test('search_docs preserves the area and returns a heading read_doc can open', async () => {
  const client = new Client({ name: 'search-test', version: '1' })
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
    const result = await call('search_docs', { query: 'edge exposure' })
    const hit = result.find((p) => p.file === 'docs/api/api.md')
    assert.equal(hit.section, 'api')
    assert.deepEqual(hit.matchedSection, {
      id: 'edge-exposure',
      title: 'Edge exposure',
    })
    const page = await call('read_doc', {
      file: hit.file,
      section: hit.matchedSection.id,
    })
    assert.ok(page.markdown.startsWith('## Edge exposure'))
  } finally {
    await client.close()
  }
})
