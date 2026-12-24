import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { openStore } from './learning/store.mjs'
import { hook } from './learning/hook.mjs'
import { extract, summarize, digestInput } from './learning/fallback.mjs'
import { localRequest } from './learning/dashboard.mjs'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-test-'))
process.env.HOME = tmp
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
// A stand-in for the Claude Code CLI: it records where it ran and with what.
fs.mkdirSync(tmp + '/bin')
fs.writeFileSync(
  tmp + '/bin/claude',
  '#!/bin/sh\necho "$PWD|$*" >> "$HOME/claude.log"\n',
  { mode: 0o755 },
)
process.env.PATH = tmp + '/bin' + path.delimiter + process.env.PATH
const claude = () => fs.readFileSync(tmp + '/claude.log', 'utf8')
const kb = fs.realpathSync('.')
const project = () => fs.mkdtempSync(path.join(tmp, "Duy's lab "))
const example = {
  topic: 'reconcile-order',
  target: 'project',
  finding: 'A removed target caused a reconcile error in the synthetic test.',
  evidence: 'A local test showed the error only after target removal.',
  nextCheck: 'Recheck the workload name before inspecting the scaler.',
}
test('Project setup merges settings once, doctor uses real MCP and preserves unrelated client entries', () => {
  const root = project()
  fs.writeFileSync(
    path.join(root, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        another: { command: 'other' },
        // What setup wrote before it registered in the local scope.
        'duynhlab-kb': {
          type: 'stdio',
          command: process.execPath,
          args: [kb + '/scripts/mcp.mjs', '--project', root, '--auto'],
        },
      },
    }),
  )
  const run = (script, ...args) =>
    spawnSync(
      process.execPath,
      ['scripts/learning/' + script + '.mjs', ...args],
      { encoding: 'utf8' },
    )
  for (let i = 0; i < 2; i++) {
    const result = run('setup', root, 'both')
    assert.equal(result.status, 0, result.stderr)
  }
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
  const hooks = JSON.parse(read('.codex/hooks.json')).hooks
  assert.equal(hooks.Stop.length, 1)
  assert.equal(
    JSON.parse(read('.mcp.json')).mcpServers.another.command,
    'other',
  )
  // No machine path is left in the project's shared file.
  assert.ok(!read('.mcp.json').includes('duynhlab-kb'))
  assert.ok(
    claude().includes(
      fs.realpathSync(root) +
        '|mcp add --scope local duynhlab-kb -- node ' +
        kb +
        '/scripts/mcp.mjs --project ' +
        fs.realpathSync(root) +
        ' --auto',
    ),
    claude(),
  )
  assert.equal(read('.codex/config.toml').split('duynhlab-kb').length, 2)
  assert.equal(run('doctor').status, 0)
  const result = spawnSync(
    'sh',
    ['-c', hooks.UserPromptSubmit[0].hooks[0].command],
    {
      input: JSON.stringify({
        session_id: 'new',
        hook_event_name: 'UserPromptSubmit',
        cwd: root,
      }),
      encoding: 'utf8',
    },
  )
  assert.match(result.stdout, /ticket [0-9a-f-]{36}/)
  assert.notEqual(run('setup', root, 'both', '--ollama', 'example').status, 0)
  assert.equal(read('.codex/hooks.json'), read('.claude/settings.local.json'))
  assert.equal(run('disconnect', root).status, 0)
  assert.equal(
    JSON.parse(read('.mcp.json')).mcpServers.another.command,
    'other',
  )
  assert.ok(!read('.codex/config.toml').includes('duynhlab-kb'))
  assert.ok(!read('.claude/settings.local.json').includes('hook.mjs'))
  assert.ok(
    claude().includes(
      fs.realpathSync(root) + '|mcp remove --scope local duynhlab-kb',
    ),
  )
})
test('Setup registers nothing where the plugin carries the server, and removes an older entry', () => {
  const root = fs.realpathSync(project())
  fs.mkdirSync(root + '/.claude')
  fs.writeFileSync(
    root + '/.claude/settings.json',
    JSON.stringify({ enabledPlugins: { 'duynhlab@duynhlab': true } }),
  )
  const run = (script, ...args) =>
    spawnSync(
      process.execPath,
      ['scripts/learning/' + script + '.mjs', ...args],
      { encoding: 'utf8' },
    )
  const done = run('setup', root, 'claude')
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /plugin carries/)
  assert.ok(claude().includes(root + '|mcp remove --scope local duynhlab-kb'))
  assert.ok(!claude().includes(root + '|mcp add'))
  assert.match(
    fs.readFileSync(root + '/.claude/settings.local.json', 'utf8'),
    /hook\.mjs/,
  )
  assert.equal(run('doctor').status, 0)
  assert.ok(claude().includes(root + '|mcp get plugin:duynhlab:duynhlab-kb'))
  // A worktree on a branch from before the plugin was enabled shares the
  // main checkout's entry, so it gets none either.
  const git = (...args) =>
    assert.equal(spawnSync('git', ['-C', root, ...args]).status, 0)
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
  const old = root + '.old'
  git('worktree', 'add', '-q', '-b', 'old', old)
  const behind = run('setup', old, 'claude')
  assert.equal(behind.status, 0, behind.stderr)
  assert.match(behind.stdout, /rebase/)
  assert.ok(!claude().includes(old + '|mcp add'))
  assert.equal(run('disconnect', root).status, 0)
})
test('Setup in a linked worktree writes the main checkout configuration and disconnect keeps the registration', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'wt-')))
  const main = path.join(base, 'main')
  const tree = path.join(base, 'main.feature')
  fs.mkdirSync(main)
  const git = (...args) =>
    assert.equal(spawnSync('git', ['-C', main, ...args]).status, 0)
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
  const run = (script, ...args) =>
    spawnSync(
      process.execPath,
      ['scripts/learning/' + script + '.mjs', ...args],
      { encoding: 'utf8' },
    )
  assert.equal(run('setup', main, 'claude').status, 0)
  const second = run('setup', tree, 'claude')
  assert.equal(second.status, 0, second.stderr)
  const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8')
  // Local scope is keyed by path, so each checkout registers itself, and a
  // checkout with docs answers from its own.
  for (const dir of [main, tree]) {
    assert.ok(!fs.existsSync(path.join(dir, '.mcp.json')))
    assert.ok(claude().includes(dir + '|mcp add --scope local duynhlab-kb'))
  }
  assert.equal(
    read(tree, '.claude/settings.local.json'),
    read(main, '.claude/settings.local.json'),
  )
  assert.equal(run('doctor').status, 0)
  assert.equal(run('disconnect', tree).status, 0)
  assert.ok(claude().includes(tree + '|mcp remove --scope local duynhlab-kb'))
  assert.ok(
    !claude().includes(main + '|mcp remove --scope local duynhlab-kb\n' + tree),
  )
  assert.equal(run('doctor').status, 0)
  assert.equal(run('disconnect', main).status, 0)
  assert.notEqual(run('doctor').status, 0)
})
test('One task creates private Markdown, next session retrieves an unverified hint, no-kb skips, rejection clears it', async () => {
  const cwd = project(),
    db = openStore(cwd)
  const submit = (prompt, session_id) =>
    hook(
      { cwd, session_id, prompt, hook_event_name: 'UserPromptSubmit' },
      cwd,
      true,
    )
  try {
    await submit('Reconcile', '1')
    const ticket = db.ticketFor('1')
    const [{ id }] = db.finish({ ticket, lessons: [example] }, true)
    assert.equal(db.ticketFor('1'), undefined)
    const folder = path.join(path.dirname(db.file), 'generated-notes')
    const note = path.join(folder, 'note-reconcile-order.md')
    assert.ok(fs.readFileSync(note, 'utf8').includes(example.finding))
    assert.ok(
      fs
        .readFileSync(path.join(folder, 'MEMORY.md'), 'utf8')
        .includes('note-reconcile-order.md'),
    )
    assert.match(
      (await submit('Reconcile', '2')).hookSpecificOutput.additionalContext,
      /reconcile-order \(pending\)/,
    )
    assert.deepEqual(await submit('[no-kb] Reconcile', '2'), {})
    assert.equal(db.ticketFor('2'), undefined)
    assert.equal(db.recall('reconcile-order', true).length, 1)
    assert.equal(db.recall('reconcile-order').length, 0)
    db.decide(id, 'reject')
    assert.equal(fs.existsSync(note), false)
    assert.equal(db.events()[0].state, 'rejected')
  } finally {
    db.close()
  }
})
test('Loopback only with exact origin, port, method and header', () => {
  const req = {
    headers: {
      origin: 'http://localhost:5173',
      host: 'localhost:5173',
      'x-kb-local': '1',
      'sec-fetch-site': 'same-origin',
    },
    method: 'POST',
    socket: { remoteAddress: '127.0.0.1' },
  }
  assert.ok(localRequest(req))
  for (const change of [
    { method: 'GET' },
    { socket: { remoteAddress: '192.168.1.1' } },
    { headers: { ...req.headers, origin: 'https://outside.example' } },
    { headers: { ...req.headers, host: 'localhost:5174' } },
  ])
    assert.ok(!localRequest({ ...req, ...change }))
})
test('Ollama transport fixture validates output, ignores sensitive messages, refuses remote models and refreshes only on new evidence', async () => {
  let count = 0
  const request = async (url, options) => {
    assert.ok(url.startsWith('http://127.0.0.1:11434/'))
    assert.equal(options.redirect, 'error')
    if (url.endsWith('/show'))
      return Response.json({ details: { family: 'test' } })
    count++
    const body = JSON.parse(options.body)
    const result = body.format.properties.lessons
      ? { lessons: [example] }
      : {
          summary: 'One possible correlation in a test.',
          verify: 'Investigate the target.',
        }
    return Response.json({ response: JSON.stringify(result) })
  }
  assert.deepEqual(
    await extract('local', 'token=example ' + example.finding, request),
    [],
  )
  assert.equal(count, 0)
  assert.deepEqual(await extract('local', example.finding, request), [example])
  await assert.rejects(() =>
    extract('local', example.finding, async () =>
      Response.json({ remote_host: 'test', details: { family: 'test' } }),
    ),
  )
  const db = openStore(project())
  try {
    const [r] = db.finish({ ticket: db.start('a'), lessons: [example] })
    assert.equal(await summarize(db, 'local', request), true)
    assert.equal(await summarize(db, 'local', request), false)
    assert.equal(count, 2)
    assert.deepEqual(db.digest(digestInput(db.report()).key).ids, [r.id])
    db.decide(r.id, 'reject')
    assert.equal(digestInput(db.report()), null)
  } finally {
    db.close()
  }
})
test('Graph indexes complete directed Markdown links and both layouts with no private data', () => {
  const read = (f) => JSON.parse(fs.readFileSync('.generated/' + f + '.json'))
  const catalog = read('catalog'),
    incoming = read('incoming'),
    graph = read('graph')
  assert.equal(graph.nodes.length, catalog.length)
  assert.equal(graph.edges.length, Object.values(incoming).flat().length)
  for (const [a, b] of graph.edges)
    assert.ok(incoming[catalog[b].file].includes(catalog[a].file))
  for (const n of graph.nodes) {
    assert.equal(n.flat.length, 3)
    assert.equal(n.space.length, 3)
    assert.ok([...n.flat, ...n.space].every(Number.isFinite))
  }
  assert.ok(graph.nodes.some((n) => n.space[2] !== 0))
  for (const route of ['graph', 'knowledge', 'timeline']) {
    const html = fs.readFileSync('dist/client/' + route + '/index.html', 'utf8')
    assert.ok(!html.includes(example.finding))
    if (route !== 'graph') assert.match(html, /Private notes are only/)
  }
  assert.ok(!fs.existsSync('dist/client/__local'))
})
test('The store counts tickets by how they ended, and keeps nothing else about them', () => {
  const db = openStore(project())
  try {
    db.finish({ ticket: db.start('one'), lessons: [] })
    db.finish({ ticket: db.start('two'), lessons: [] })
    db.finish({ ticket: db.start('three'), lessons: [example] })
    db.start('four')
    db.remind('four')
    assert.deepEqual(db.usage(7), {
      days: 7,
      opened: 4,
      empty: 2,
      lessons: 1,
      reminded: 1,
      unanswered: 1,
    })
  } finally {
    db.close()
  }
})
