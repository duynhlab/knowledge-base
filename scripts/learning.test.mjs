import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { Client } from '@modelcontextprotocol/client'
import { openStore } from './learning/store.mjs'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-learning-'))
process.env.HOME = tmp
const root = path.join(tmp, 'lab')
const other = path.join(tmp, 'different')
fs.mkdirSync(root)
fs.mkdirSync(other)
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const note = {
  topic: 'keda-object-reconcile',
  target: 'docs/runbooks/keda/KedaScaledObjectErrors.md',
  finding: 'Reconcile errors can indicate a missing scale target.',
  evidence: 'Kind fixture. The target was absent in a simulated drill.',
  nextCheck:
    'Compare the target with the worker version before checking trigger health.',
}
function hook(name, session_id, extra = {}) {
  const input = { session_id, cwd: root, hook_event_name: name, ...extra }
  const out = spawnSync(
    process.execPath,
    ['scripts/learning/hook.mjs', root, '--remind'],
    { input: JSON.stringify(input), encoding: 'utf8' },
  )
  assert.equal(out.status, 0)
  return JSON.parse(out.stdout)
}
const start = (s) =>
  hook('UserPromptSubmit', s, {
    prompt: 'UNSAVED_PROMPT_CANARY',
  }).hookSpecificOutput.additionalContext.match(/ticket ([\da-f-]{36})/)[1]
test('One reminder at most, correct directory, no prompt or transcript storage', () => {
  const ticket = start('A')
  assert.deepEqual(hook('Stop', 'A', { stop_hook_active: true }), {})
  const r = hook('Stop', 'A', {
    last_assistant_message: 'UNSAVED_OUTPUT_CANARY',
  })
  assert.equal(r.decision, 'block')
  assert.ok(r.reason.includes(ticket))
  assert.deepEqual(hook('Stop', 'A'), {})
  assert.deepEqual(hook('UserPromptSubmit', 'A', { cwd: other }), {})
  const s = openStore(root)
  assert.deepEqual(s.finish({ ticket, lessons: [] }), [])
  assert.throws(() => s.finish({ ticket, lessons: [note] }))
  const name = s.file
  s.close()
  assert.equal(fs.readFileSync(name).includes('UNSAVED_'), false)
})
test('Hook to MCP, review, recall, duplicate, isolation and restricted writes', async () => {
  const c = new Client({ name: 'test', version: '1' })
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp.mjs', '--project', root],
      env: { HOME: tmp },
    }),
  )
  const invoke = async (name, args) => {
    const r = await c.callTool({ name, arguments: args })
    assert.ok(!r.isError, r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const s = openStore(root),
    b = openStore(other)
  try {
    const first = start('first'),
      second = start('second')
    const receipt = await invoke('finish_task', {
      ticket: first,
      lessons: [note],
    })
    assert.equal(receipt.records[0].state, 'pending')
    assert.deepEqual(
      await invoke('finish_task', { ticket: first, lessons: [note] }),
      receipt,
    )
    assert.deepEqual(hook('Stop', 'first'), {})
    assert.equal(
      (await invoke('finish_task', { ticket: second, lessons: [note] }))
        .records[0].duplicate,
      true,
    )
    assert.deepEqual(await invoke('recall_lessons', { query: 'KEDA' }), [])
    assert.equal(
      (await invoke('recall_lessons', { query: 'KEDA', includePending: true }))
        .length,
      1,
    )
    assert.equal(s.decide(receipt.records[0].id, 'approve'), 'approved locally')
    assert.equal(
      (await invoke('recall_lessons', { query: 'KEDA' }))[0].status,
      'approved',
    )
    assert.deepEqual(b.recall('KEDA', true), [])
    assert.ok(!(await c.listTools()).tools.some((t) => t.name === 'approve'))
    assert.ok(!fs.existsSync('dist/client/learning.sqlite'))
  } finally {
    await c.close()
    s.close()
    b.close()
  }
})
test('Blocked inputs roll back, archived targets and invalid paths cannot be saved', () => {
  const s = openStore(other)
  const ticket = s.start('safe')
  for (const data of [
    { evidence: 'token=example-do-not-store' },
    { finding: 'Avoid contact example@example.org' },
    { target: '../package.json' },
    { target: 'docs/platform/kong-gateway.md' },
  ]) {
    assert.throws(() =>
      s.finish({ ticket, lessons: [note, { ...note, ...data }] }),
    )
  }
  assert.deepEqual(s.report(), [])
  s.close()
})
test('Explicit replacement, stale and changed sources excluded, rejection', () => {
  const s = openStore(other)
  const add = (finding) =>
    s.finish({ ticket: s.start('session'), lessons: [{ ...note, finding }] })[0]
      .id
  const a = add('First claim in an isolated test.')
  s.decide(a, 'approve')
  const b = add('Revised finding in a second test.')
  assert.equal(s.report()[0].action, 'compare')
  assert.throws(() => s.decide(b, 'approve'))
  s.decide(b, 'approve', a)
  assert.deepEqual(
    s.recall('KEDA').map((r) => r.id),
    [b],
  )
  const db = new DatabaseSync(s.file)
  db.prepare('UPDATE lessons SET reviewed=1 WHERE id=?').run(b)
  assert.equal(s.report()[0].items[0].status, 'review-due')
  assert.deepEqual(s.recall('KEDA'), [])
  s.decide(b, 'approve')
  db.prepare("UPDATE lessons SET revision='changed' WHERE id=?").run(b)
  assert.equal(s.report()[0].items[0].status, 'source-changed')
  assert.deepEqual(s.recall('KEDA'), [])
  assert.throws(() => s.decide(b, 'approve'))
  s.decide(b, 'reject')
  assert.deepEqual(s.report(), [])
  db.close()
  s.close()
})

test('Checkpoint survives, exact paragraph can be accepted locally and novel claims remain pending', () => {
  const project = fs.mkdtempSync(path.join(tmp, 'review-'))
  const s = openStore(project)
  const ticket = s.start('review')
  const target = 'docs/networking/envoy-gateway.md'
  const finding = fs
    .readFileSync(target, 'utf8')
    .split(/\r?\n\r?\n/)
    // A finding holds 450 characters, and one below appends to it.
    .find((block) => /^[A-Z]/.test(block) && block.length < 400)
    .replace(/\s+/g, ' ')
    .trim()
  const excerpt = {
    ...note,
    topic: 'reference-envoy-edge',
    target,
    finding,
    evidence: 'source-paragraph',
  }
  assert.equal(
    s.finish({ ticket, lessons: [excerpt], checkpoint: true }, true)[0].state,
    'pending',
  )
  assert.equal(s.recall('envoy').length, 0)
  assert.equal(s.consolidate(false), 0)
  assert.equal(s.consolidate(true), 1)
  assert.equal(s.consolidate(true), 0)
  assert.equal(s.recall('envoy')[0].origin, 'source-excerpt')
  assert.ok(!s.recall('envoy')[0].nextCheck.includes('worker'))
  const invented = {
    ...excerpt,
    topic: 'reference-envoy-claim',
    finding: finding + ' Unverified.',
  }
  assert.equal(
    s.finish({ ticket, lessons: [invented] }, true)[0].state,
    'pending',
  )
  assert.equal(s.similar().length, 1)
  assert.equal(s.recall('envoy').length, 1)
  assert.deepEqual(
    s.history().map((x) => x.state),
    ['pending', 'approved', 'pending'],
  )
  s.close()
})
test('Change to a watched local manifest excludes an approved note from recall', () => {
  const project = fs.mkdtempSync(path.join(tmp, 'lab-'))
  const target = path.join(
    project,
    'kubernetes/infra/controllers/keda/helmrelease.yaml',
  )
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, 'version: 1')
  const s = openStore(project)
  const record = s.finish({ ticket: s.start('check'), lessons: [note] })[0]
  s.decide(record.id, 'approve')
  assert.equal(s.recall('keda').length, 1)
  fs.writeFileSync(target, 'version: 2')
  assert.equal(s.report()[0].items[0].status, 'source-changed')
  assert.equal(s.recall('keda').length, 0)
  s.close()
})
function repoWithWorktree() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'repo-')))
  const main = path.join(base, 'main')
  const tree = path.join(base, 'main.feature')
  fs.mkdirSync(main)
  const git = (...args) => {
    const r = spawnSync('git', ['-C', main, ...args], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  }
  git('init', '-q', '-b', 'main')
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  )
  git('worktree', 'add', '-q', '-b', 'feature', tree)
  return { base, main, tree }
}
test('A linked git worktree shares the store and the hook of its main checkout', () => {
  const { base, main, tree } = repoWithWorktree()
  const run = (cwd) => {
    const out = spawnSync(
      process.execPath,
      ['scripts/learning/hook.mjs', main, '--remind'],
      {
        input: JSON.stringify({
          session_id: 'wt',
          cwd,
          hook_event_name: 'UserPromptSubmit',
          prompt: 'x',
        }),
        encoding: 'utf8',
      },
    )
    return JSON.parse(out.stdout)
  }
  assert.match(run(tree).hookSpecificOutput.additionalContext, /ticket /)
  const a = openStore(main)
  const b = openStore(tree)
  assert.equal(b.file, a.file)
  assert.equal(b.project, main)
  const record = b.finish({
    ticket: b.start('s'),
    lessons: [{ ...note, target: 'project' }],
  })[0]
  assert.equal(a.report()[0].items[0].id, record.id)
  a.close()
  b.close()
  // A directory that only claims to be a worktree gets no access.
  const forged = path.join(base, 'forged')
  fs.mkdirSync(forged)
  fs.writeFileSync(
    path.join(forged, '.git'),
    'gitdir: ' + path.join(main, '.git/worktrees/main.feature') + '\n',
  )
  assert.deepEqual(run(forged), {})
  const f = openStore(forged)
  assert.notEqual(f.file, openStore(main).file)
  f.close()
  assert.deepEqual(run(path.join(base)), {})
})
