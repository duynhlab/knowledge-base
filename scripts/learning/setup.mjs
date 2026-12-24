// Project-scoped opt-in. No global CLI settings, no implicit permission grants.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  activeFile,
  config,
  claudeCli,
  carried,
  legacyEntry,
  site,
  profiles,
  repoRoot,
  projectSettings,
} from './settings.mjs'
import { openStore } from './store.mjs'
import { persist } from './notebook.mjs'
const [folder = '.', client = 'codex', ...flags] = process.argv.slice(2)
if (
  process.platform === 'win32' ||
  !['codex', 'claude', 'both'].includes(client) ||
  (flags.length &&
    (flags.length !== 2 ||
      flags[0] !== '--ollama' ||
      !/^[-\w.:/]+$/.test(flags[1]) ||
      flags[1].toLowerCase().includes('cloud')))
)
  throw Error(
    'macOS/Linux: npm run setup -- /project codex|claude|both [--ollama LOCAL_MODEL]',
  )
// Files go to the given checkout. A linked worktree registers its main checkout.
const checkout = fs.realpathSync(folder)
const project = repoRoot(checkout)
if (/[\r\n]/.test(project + checkout)) throw Error('Invalid path')
if (!fs.existsSync(path.join(site, '.generated/catalog.json'))) {
  const r = spawnSync(process.execPath, ['scripts/index.mjs'], {
    stdio: 'inherit',
    cwd: site,
  })
  if (r.status !== 0) throw Error('Run npm run index first')
}
const db = openStore(project)
db.sync()
db.close()
const known =
  checkout !== project && profiles().find((entry) => entry.project === project)
const model = known ? known.model : flags[1]
const { hooks, toml, claude } = config(project, model)
const writes = []
function plan(rel, change) {
  const file = path.join(checkout, rel),
    parent = path.dirname(file)
  fs.mkdirSync(parent, { recursive: true })
  if (
    fs.realpathSync(parent) !== parent ||
    fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()
  )
    throw Error('Refused symlink: ' + rel)
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const next = change(prev)
  if (next !== prev) writes.push([file, next])
}
function json(prev, edit) {
  const data = prev ? JSON.parse(prev) : {}
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw Error('Expected a settings object')
  edit(data)
  return JSON.stringify(data, null, 2) + '\n'
}
function mergeHooks(o) {
  o.hooks ??= {}
  for (const event of ['UserPromptSubmit', 'Stop']) {
    const list = (o.hooks[event] ??= [])
    const found = list
      .flatMap((g) => g.hooks || [])
      .filter((h) => h.command?.includes('learning/hook.mjs'))
    if (found.some((h) => h.command !== hooks.hooks[0].command))
      throw Error(
        'Different KB hook exists. Remove only that entry before switching configuration.',
      )
    if (!found.length) list.push(hooks)
  }
}
if (client !== 'claude') {
  plan('.codex/hooks.json', (prev) => json(prev, mergeHooks))
  plan('.codex/config.toml', (prev) => {
    if (prev.includes(toml)) return prev
    if (prev.includes('duynhlab-kb'))
      throw Error('Existing Codex KB entry differs. Resolve it first.')
    return prev + (prev ? '\n' : '') + toml
  })
}
if (client !== 'codex') {
  plan('.claude/settings.local.json', (prev) => json(prev, mergeHooks))
  // An entry an older setup left in the shared file holds machine paths.
  if (fs.existsSync(path.join(checkout, '.mcp.json')))
    plan('.mcp.json', (prev) =>
      json(prev, (o) => {
        if (legacyEntry(o.mcpServers?.['duynhlab-kb']))
          delete o.mcpServers['duynhlab-kb']
      }),
    )
}
for (const [file, content] of writes) {
  persist(file, content)
  console.log('Configured', file)
}
if (client !== 'codex') {
  // A checkout with docs answers from its own, not from the snapshot.
  const docs = path.join(checkout, 'docs')
  claudeCli(checkout, ['mcp', 'remove', '--scope', 'local', 'duynhlab-kb'])
  if (carried(checkout))
    console.log(
      'The duynhlab plugin carries the server here: nothing registered, and an older local entry removed',
    )
  // A repository and its worktrees share one local entry, so registering
  // for this worktree would give the main checkout a second server.
  else if (carried(project))
    console.log(
      'This branch does not enable the duynhlab plugin yet: rebase it onto the main checkout to get the server. Nothing registered.',
    )
  else {
    const added = claudeCli(
      checkout,
      claude(...(fs.existsSync(docs) ? ['--docs', docs] : [])),
    )
    if (added.status !== 0)
      throw Error('claude mcp add failed: ' + added.stderr.trim())
    console.log('Registered duynhlab-kb in the Claude Code local scope')
  }
}
persist(
  activeFile,
  projectSettings([
    known || { project, client, model },
    ...profiles().filter((entry) => entry.project !== project),
  ]),
)
console.log(
  'Active project:',
  project,
  checkout === project ? '' : '· worktree ' + checkout,
  '·',
  client,
  '\nRestart the client in this directory and review MCP and hook permissions.',
)
