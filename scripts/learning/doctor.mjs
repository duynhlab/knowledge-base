import { checkLocal } from './fallback.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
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
