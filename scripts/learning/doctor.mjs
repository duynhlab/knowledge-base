import { revision } from '../revision.mjs'
import { checkLocal } from './fallback.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { Client } from '@modelcontextprotocol/client'
import {
  config,
  settings,
  claudeCli,
  legacyEntry,
  carried,
  pluginServer,
} from './settings.mjs'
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
  // Codex has no personal scope: its files sit in the project.
  if (
    spawnSync('git', ['-C', project, 'check-ignore', '-q', '.codex']).status !==
    0
  )
    console.log(
      'WARN .codex/ holds machine paths and this repository does not ignore it',
    )
  validate('.codex/hooks.json')
  check(read('.codex/config.toml').includes(toml), 'Codex MCP entry')
}
if (client !== 'codex') {
  validate('.claude/settings.local.json')
  const plugin = carried(project)
  check(
    claudeCli(project, ['mcp', 'get', plugin ? pluginServer : 'duynhlab-kb'])
      .status === 0,
    plugin
      ? 'Claude MCP server from the duynhlab plugin'
      : 'Claude MCP entry in the local scope',
  )
  check(
    !fs.existsSync(path.join(project, '.mcp.json')) ||
      !legacyEntry(JSON.parse(read('.mcp.json')).mcpServers?.['duynhlab-kb']),
    'No machine path in the shared .mcp.json',
  )
}
// A project without docs/ is answered from this checkout's last index.
const snapshot = fs.existsSync('.generated/source.json')
  ? JSON.parse(fs.readFileSync('.generated/source.json', 'utf8'))
  : null
const head = revision('.').ref
// The plugin's server reads the checkout's own docs, so the snapshot's
// age says nothing about its answers.
const own =
  client !== 'codex' &&
  carried(project) &&
  fs.existsSync(path.join(project, 'docs'))
console.log(
  own
    ? 'OK The server answers from the docs of the checkout it starts in'
    : !snapshot
      ? 'WARN No index here: run npm run index'
      : snapshot.ref === head && !snapshot.uncommitted
        ? 'OK The index is of this checkout at ' + head.slice(0, 12)
        : 'WARN The index is of ' +
          snapshot.ref.slice(0, 12) +
          (snapshot.uncommitted ? ' with uncommitted docs' : '') +
          ', this checkout is at ' +
          head.slice(0, 12) +
          ': run npm run index',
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
  const week = db.usage(7)
  console.log(
    'Tickets, last 7 days:',
    week.opened,
    'opened ·',
    week.empty,
    'closed empty ·',
    week.lessons,
    'closed with lessons ·',
    week.unanswered,
    'never closed ·',
    week.reminded,
    'needed a reminder',
  )
} finally {
  db.close()
}
const rpc = new Client({ name: 'kb-doctor', version: '0.6.0' })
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
