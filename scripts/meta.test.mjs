import test from 'node:test'
import assert from 'node:assert/strict'
import {
  frontmatter,
  body,
  lifecycle,
  successors,
  classify,
  outline,
  summarize,
  readable,
} from './meta.mjs'
import { search, score, label } from '../src/search.ts'

test('A status is one value from the closed set', () => {
  assert.equal(lifecycle('inactive'), 'inactive')
  assert.equal(lifecycle('not deployed'), 'not deployed')
  assert.equal(lifecycle(undefined), '')
  for (const status of ['inactive on Kind', 'implementable', 'Active'])
    assert.throws(() => lifecycle(status, 'docs/x.md'), /Unknown status/)
  assert.throws(
    () => classify({ type: 'runbook', status: 'accepted' }, 'docs/x.md'),
    /Unknown status/,
  )
  assert.equal(
    classify({ type: 'template', status: 'active / gated' }, 'docs/t.md').state,
    'Template',
  )
  assert.ok(
    classify({ type: 'rfc', status: 'rejected' }, 'docs/r.md').historical,
  )
})
test('A successor is every Markdown link in superseded_by', () => {
  assert.deepEqual(
    successors({
      superseded_by:
        '[RFC-0020](../RFC-0020/research.md), [RFC-0006](../RFC-0006/README.md)',
    }),
    [
      { title: 'RFC-0020', href: '../RFC-0020/research.md' },
      { title: 'RFC-0006', href: '../RFC-0006/README.md' },
    ],
  )
  assert.deepEqual(successors({}), [])
})
test('Type, status and severity stay apart from the labels derived from them', () => {
  const runbook = classify(
    {
      type: 'runbook',
      severity: 'warning at `< 7` days / critical at `< 1` day',
    },
    'docs/runbooks/envoy-gateway/EdgeCertExpiry.md',
  )
  assert.deepEqual(runbook.severity, ['warning', 'critical'])
  assert.equal(runbook.lifecycle, '')
  assert.equal(runbook.kind, 'Runbook')
  assert.ok(runbook.current)
  assert.deepEqual(
    classify({ type: 'runbook' }, 'docs/x/Watchdog.md').severity,
    [],
  )
  const hub = classify({}, 'docs/platform/README.md')
  assert.equal(hub.kind, 'Index')
  const old = classify(
    { type: 'adr', status: 'superseded' },
    'docs/decisions/adr/ADR-002/README.md',
  )
  assert.ok(old.historical && !old.current)
  assert.equal(old.state, 'Superseded')
  assert.equal(
    classify({ status: 'archived' }, 'docs/observability/tracing/jaeger.md')
      .state,
    'Archived',
  )
  assert.equal(
    classify({ status: 'inactive', type: 'runbook' }, 'docs/a.md').historical,
    false,
  )
  assert.equal(
    classify(
      {},
      'docs/observability/instrumentation/event-catalog.generated.md',
    ).kind,
    'Generated',
  )
  assert.equal(
    classify({ type: 'template' }, 'docs/_templates/x.md').current,
    false,
  )
  assert.equal(
    readable('docs/observability/instrumentation/event-catalog.generated.md'),
    'Event catalog',
  )
})
test('Frontmatter is data and never the opening paragraph', () => {
  const page =
    '---\ntype: runbook\nsource: "`a.yaml`: x"\n---\n\n# T\n\nBody text.\n'
  assert.deepEqual(frontmatter(page, 'f'), {
    type: 'runbook',
    source: '`a.yaml`: x',
  })
  assert.equal(body(page), '\n# T\n\nBody text.\n')
  assert.throws(
    () => frontmatter('---\nlist:\n  - a\n---\n', 'f'),
    /Bad frontmatter/,
  )
  assert.throws(() => frontmatter('---\na: b\n', 'f'), /Unclosed/)
})
const lead = (meta, text, title = 'T') => {
  const md = body(text)
  return summarize(meta, md, outline(md), title)
}
test('A summary falls back through Meaning, the old key and the first paragraph', () => {
  const meaning =
    '# A\n\n## Meaning\n\n```promql\nup == 0\n```\n\n| a | b |\n|---|---|\n\nThe error rate has stayed above zero for five minutes. More detail follows here.\n\n## Impact\n\nNothing scales.\n'
  assert.deepEqual(lead({}, meaning), {
    summary: 'The error rate has stayed above zero for five minutes.',
    from: 'Meaning',
  })
  assert.equal(lead({ summary: 'Stated.' }, meaning).from, 'summary')
  const keyed =
    '# A\n\n## Why this fires\n\nSomething unrelated to the first sentence of the page.\n'
  assert.deepEqual(
    lead(
      {
        meaning:
          'Reservations fail for an infrastructure reason, not a business one.',
      },
      keyed,
    ),
    {
      summary:
        'Reservations fail for an infrastructure reason, not a business one.',
      from: 'meaning',
    },
  )
  const joined =
    '# A\n\n## Meaning and impact\n\nThe table holds more parts than retention allows for now.\n'
  assert.equal(lead({}, joined).from, 'Meaning and impact')
  const plain =
    '# A\n\n<!-- generated -->\n\n- a list\n\nThe first real paragraph of this page says what it is.\n'
  assert.deepEqual(lead({}, plain), {
    summary: 'The first real paragraph of this page says what it is.',
    from: 'first paragraph',
  })
  assert.deepEqual(lead({}, '| a |\n|---|\n| b |\n', 'Event catalog'), {
    summary: 'Event catalog',
    from: 'title',
  })
})
test('An outline keeps underscores, numbers repeats and skips fenced headings', () => {
  const md =
    '# T\n\n## 5. The `trace_id` view\n\n```bash\n# not a heading\n```\n\n## Check\n\n### Sub\n\n## Check\n\n~~~text\n## nor this\n~~~\n'
  const sections = outline(md)
  assert.deepEqual(
    sections.map((s) => s.id),
    ['t', '5-the-trace_id-view', 'check', 'sub', 'check-1'],
  )
  const check = sections[2]
  assert.ok(md.slice(check.start, check.end).includes('### Sub'))
  assert.ok(!md.slice(check.start, check.end).includes('## Check\n\n~~~'))
  assert.deepEqual(
    outline(md, ['a', 'b', 'c', 'd', 'e']).map((s) => s.id),
    ['a', 'b', 'c', 'd', 'e'],
  )
})
const entry = (over) => ({
  file: 'docs/x.md',
  url: '/docs/x/',
  title: 'X',
  section: 'platform',
  summary: 'A page.',
  kind: 'Guide',
  lifecycle: '',
  severity: [],
  historical: false,
  current: true,
  state: 'Guide',
  ...over,
})
test('Search ranks before it cuts, and names beat mentions', () => {
  const noise = Array.from({ length: 30 }, (_, i) =>
    entry({
      file: 'docs/n' + i + '.md',
      title: 'Scaler notes ' + i,
      summary: 'Mentions FooAlert in passing.',
    }),
  )
  const exact = entry({
    file: 'docs/runbooks/foo/FooAlert.md',
    title: 'FooAlert',
    type: 'runbook',
    kind: 'Runbook',
    severity: ['warning'],
    lifecycle: 'active',
    metrics: '`foo_errors_total`',
    summary: 'The error rate stayed above zero.',
  })
  const catalog = [...noise, exact]
  assert.equal(search(catalog, 'FooAlert')[0], exact)
  assert.equal(search(catalog, 'foo_errors_total')[0], exact)
  assert.equal(search(catalog, 'scaler notes').length, 12)
  assert.equal(label(exact), 'Runbook · Warning · Active')
  assert.equal(score(exact, 'nothing here'), 0)
  assert.equal(
    score(exact, 'why is the FooAlert not ok', 'ok'),
    score(exact, 'fooalert ok', 'ok'),
  )
})
test('History and templates are searched only on purpose', () => {
  const gone = entry({
    file: 'docs/old.md',
    title: 'Old gateway',
    lifecycle: 'archived',
    historical: true,
    current: false,
  })
  const draft = entry({
    file: 'docs/p.md',
    title: 'Gateway proposal',
    lifecycle: 'proposed',
    current: false,
  })
  const form = entry({
    file: 'docs/t.md',
    title: 'Gateway template',
    type: 'template',
    current: false,
  })
  const live = entry({ file: 'docs/g.md', title: 'Gateway' })
  const idle = entry({
    file: 'docs/i.md',
    title: 'Gateway idle alert',
    lifecycle: 'inactive',
  })
  const all = [gone, draft, form, live, idle]
  const files = (filter) =>
    search(all, 'gateway', filter)
      .map((p) => p.file)
      .sort()
  assert.deepEqual(files({}), ['docs/g.md', 'docs/i.md', 'docs/p.md'])
  assert.deepEqual(files({ scope: 'live' }), ['docs/g.md', 'docs/i.md'])
  assert.deepEqual(files({ scope: 'all' }).length, 5)
  assert.deepEqual(files({ status: 'archived' }), ['docs/old.md'])
  assert.deepEqual(files({ status: 'active' }), [])
  assert.deepEqual(files({ status: 'inactive' }), ['docs/i.md'])
  assert.deepEqual(files({ type: 'template' }), ['docs/t.md'])
})
