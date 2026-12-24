import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'

// Load the settings module only after pointing it at this disposable home.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kb-ui-')))
process.env.HOME = tmp
fs.mkdirSync(tmp + '/bin')
fs.writeFileSync(tmp + '/bin/claude', '#!/bin/sh\n', { mode: 0o755 })
process.env.PATH = tmp + '/bin' + path.delimiter + process.env.PATH
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { dashboard } = await import('./learning/dashboard.mjs')
const { openStore } = await import('./learning/store.mjs')
const { profiles } = await import('./learning/settings.mjs')

function project() {
  return fs.mkdtempSync(path.join(tmp, 'project-'))
}
function cli(script, ...args) {
  const run = spawnSync(
    process.execPath,
    ['scripts/learning/' + script + '.mjs', ...args],
    { encoding: 'utf8' },
  )
  assert.equal(run.status, 0, run.stderr)
}
function read(key) {
  const response = {
    statusCode: 200,
    setHeader() {},
    end(s) {
      this.body = JSON.parse(s)
    },
  }
  dashboard(
    {
      method: 'POST',
      socket: { remoteAddress: '127.0.0.1' },
      headers: {
        origin: 'http://localhost:5173',
        host: 'localhost:5173',
        'sec-fetch-site': 'same-origin',
        'x-kb-local': '1',
        'x-kb-project': key,
      },
    },
    response,
  )
  return response
}
function add(db, finding) {
  const ticket = db.start('test')
  return db.finish({
    ticket,
    lessons: [
      {
        topic: 'reconcile-test',
        target: 'project',
        finding,
        evidence: 'The local test observed this result.',
        nextCheck: 'Repeat the test after the change.',
      },
    ],
  })[0].id
}
test('Only registered projects can be selected, including after disconnect', () => {
  const a = project(),
    b = project()
  assert.equal(profiles({ project: a, client: 'codex' })[0].project, a)
  cli('setup', a, 'codex')
  const first = read().body.projectId
  const db = openStore(a)
  try {
    add(db, 'First project journal entry.')
  } finally {
    db.close()
  }
  cli('setup', b, 'claude')
  assert.equal(read().body.projects.length, 2)
  assert.equal(read().body.history.length, 0)
  assert.equal(
    read(first).body.history[0].finding,
    'First project journal entry.',
  )
  assert.equal(read(a).statusCode, 404)
  cli('disconnect', b)
  assert.equal(read().body.projectId, first)
  cli('disconnect', a)
  assert.equal(read(first).statusCode, 404)
  assert.equal(read().body.enabled, false)
})
test('Timeline records a single replacement and redacts rejected notes', () => {
  const db = openStore(project())
  try {
    const first = add(db, 'The first version of the synthetic finding.')
    db.decide(first, 'approve')
    const next = add(db, 'The revised version of the synthetic finding.')
    db.decide(next, 'approve', first)
    db.decide(next, 'approve')
    const rows = db.events()
    assert.equal(rows[0].replaced, null)
    assert.equal(rows[1].replaced, first)
    assert.equal(rows[2].state, 'superseded')
    db.decide(next, 'reject')
    for (const event of db.events().filter((e) => e.id === next)) {
      assert.equal(event.finding, null)
      assert.equal(event.evidence, null)
      assert.equal(event.nextCheck, null)
    }
  } finally {
    db.close()
  }
})
