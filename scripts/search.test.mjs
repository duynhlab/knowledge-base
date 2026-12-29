import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { Client } from '@modelcontextprotocol/client'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { search, expandIndex, allowed, checked } from '../src/search.ts'

const load = (name) => JSON.parse(readFileSync('.generated/' + name + '.json'))
const catalog = load('catalog')
const body = load('fulltext')
const browser = expandIndex(load('public/search'))

const cases = [
  ['KEDA not scaling', 'runbooks/keda/README'],
  ['kyverno exception', 'security/policy-exceptions'],
  ['policy exception', 'security/policy-exceptions'],
  ['kind e2e audit', 'reliability/kind-e2e-audit'],
  ['k6', 'reliability/k6'],
  ['alert catalog', 'observability/alerting/alert-catalog'],
  ['KedaScaledObjectErrors', 'runbooks/keda/KedaScaledObjectErrors'],
  ['work tracking labels', 'platform/work-tracking'],
  ['backup restore cnpg', 'runbooks/postgresql/backup-restore'],
  ['release gate', 'ci-cd/branching-and-release'],
  ['add service ResourceSetInputProvider', 'platform/add-a-service'],
  ['add a service', 'platform/add-a-service'],
  ['wave order', 'platform/flux-waves'],
  ['edge exposure', 'services/communication'],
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
    const hit = result.find((p) => p.file === 'docs/services/communication.md')
    assert.equal(hit.area, 'services')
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

test('The verified filter keeps only pages that carry the key', () => {
  const page = (file, verified) => ({
    ...catalog[0],
    file,
    title: 'Quokka crossing',
    summary: '',
    metrics: '',
    historical: false,
    current: true,
    type: undefined,
    verified,
  })
  const pages = [
    page('docs/legacy.md', undefined),
    page('docs/open.md', ''),
    page('docs/done.md', '2026-12-25 homelab@6a999fe3'),
  ]
  const files = (filter) =>
    pages.filter((p) => allowed(p, filter)).map((p) => p.file)
  assert.deepEqual(files({}), [
    'docs/legacy.md',
    'docs/open.md',
    'docs/done.md',
  ])
  assert.deepEqual(files({ verified: 'no' }), ['docs/open.md'])
  assert.deepEqual(files({ verified: 'yes' }), ['docs/done.md'])
  assert.deepEqual(
    search(pages, 'quokka', { verified: 'no' }).map((p) => p.file),
    ['docs/open.md'],
  )
  assert.equal(checked(undefined), '')
  assert.equal(checked(''), 'Not yet checked against the platform')
  assert.equal(
    checked('2026-12-25 homelab@6a999fe3'),
    'Checked against the platform on 2026-12-25',
  )
})
