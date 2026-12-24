import { checkLocal } from './fallback.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { Client } from '@modelcontextprotocol/client'
import { config, settings } from './settings.mjs'
import { openStore } from './store.mjs'
const active = settings()
if (!active)
  throw Error(
    'No project selected. Run npm run setup -- /path/to/project codex',
  )
const { project, client, model } = active
const { mcp, toml, hooks } = config(project, model)
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8')
const check = (ok, label) => {
  if (!ok) throw Error('Check ' + label)
  console.log('OK', label)
}
function validate(file) {
  const data = JSON.parse(read(file))
  for (const event of ['UserPromptSubmit', 'Stop']) {
    check(
      data.hooks[event].some((g) =>
        g.hooks.some((h) => h.command === hooks.hooks[0].command),
      ),
      file + ' ' + event,
    )
  }
}
if (client !== 'claude') {
  validate('.codex/hooks.json')
  check(read('.codex/config.toml').includes(toml), 'Codex MCP entry')
}
if (client !== 'codex') {
  validate('.claude/settings.local.json')
  const entry = JSON.parse(read('.mcp.json')).mcpServers['duynhlab-kb']
  check(
    entry.command === mcp.command &&
      JSON.stringify(mcp.args) === JSON.stringify(entry.args),
    'Claude MCP entry',
  )
}
// The snapshot answers for a commit. When the project is not on a
// descendant of it, the docs on disk and the answers can disagree.
const snapshot = JSON.parse(fs.readFileSync('knowledge/source.json', 'utf8'))
const ahead = spawnSync(
  'git',
  ['-C', project, 'merge-base', '--is-ancestor', snapshot.ref, 'HEAD'],
  { stdio: 'ignore' },
)
console.log(
  ahead.status === 0
    ? 'OK Snapshot ' +
        snapshot.ref.slice(0, 12) +
        ' is an ancestor of the project HEAD'
    : 'WARN Snapshot ' +
        snapshot.ref.slice(0, 12) +
        ' (' +
        snapshot.branch +
        ') is not an ancestor of the project HEAD: start the server with --docs <project>/docs, or run npm run sync',
)
const db = openStore(project)
try {
  db.sync()
  console.log(
    'Project:',
    project,
    '\nPrivate notes:',
    path.join(path.dirname(db.file), 'generated-notes'),
    '\nTopics:',
    db.report().length,
  )
} finally {
  db.close()
}
const rpc = new Client({ name: 'kb-doctor', version: '0.5.0' })
try {
  await rpc.connect(new StdioClientTransport(mcp))
  const list = (await rpc.listTools()).tools.map((t) => t.name)
  check(
    [
      'finish_task',
      'recall_lessons',
      'read_doc',
      'search_docs',
      'related_docs',
    ].every((name) => list.includes(name)),
    '5 MCP tools via stdio',
  )
} finally {
  await rpc.close()
}
if (model) {
  await checkLocal(model)
  console.log('OK Local Ollama model')
}
console.log('Check hook trust and enabled MCP tools in the client itself.')
