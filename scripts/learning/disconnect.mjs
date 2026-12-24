// Remove only the integration for the active project, retaining local notes.
import fs from 'node:fs'
import path from 'node:path'
import {
  settings,
  config,
  activeFile,
  profiles,
  projectSettings,
  repoRoot,
  claudeCli,
  legacyEntry,
} from './settings.mjs'
import { persist } from './notebook.mjs'
const all = profiles()
const folder = process.argv[2] && fs.realpathSync(process.argv[2])
const active = all.find((entry) => entry.project === repoRoot(folder ?? ''))
if (!active) throw Error('Specify an existing connected project.')
const { project, client, model } = active
const { hooks, toml } = config(project, model)
const writes = []
function plan(rel, fn) {
  const file = path.join(folder, rel)
  if (!fs.existsSync(file)) return
  if (fs.realpathSync(file) !== file) throw Error('Unexpected symlink')
  const original = fs.readFileSync(file, 'utf8')
  const next = fn(original)
  if (next !== original) writes.push([file, next])
}
function dropHooks(text) {
  const obj = JSON.parse(text)
  for (const event of ['UserPromptSubmit', 'Stop']) {
    const groups = obj.hooks?.[event]
    if (!groups) continue
    const keep = groups.filter(
      (g) => JSON.stringify(g) !== JSON.stringify(hooks),
    )
    if (keep.length) obj.hooks[event] = keep
    else delete obj.hooks[event]
  }
  return JSON.stringify(obj, null, 2) + '\n'
}
if (client !== 'claude') {
  plan('.codex/hooks.json', dropHooks)
  plan('.codex/config.toml', (text) => {
    const [before, after] = text.split(toml)
    if (after === undefined) return text
    if (after.trim() && !after.trimStart().startsWith('['))
      throw Error('Codex entry was extended. Remove the KB block manually.')
    return before + after
  })
}
if (client !== 'codex') {
  plan('.claude/settings.local.json', dropHooks)
  plan('.mcp.json', (text) => {
    const obj = JSON.parse(text)
    if (!legacyEntry(obj.mcpServers?.['duynhlab-kb'])) return text
    delete obj.mcpServers['duynhlab-kb']
    return JSON.stringify(obj, null, 2) + '\n'
  })
  claudeCli(folder, ['mcp', 'remove', '--scope', 'local', 'duynhlab-kb'])
}
for (const [file, text] of writes) persist(file, text)
// Removing a linked worktree keeps the registration of its main checkout.
if (folder === project) {
  const remaining = all.filter((entry) => entry.project !== project)
  if (remaining.length) persist(activeFile, projectSettings(remaining))
  else fs.unlinkSync(activeFile)
}
console.log(
  'Removed matching KB entries for',
  folder,
  '. Local notes retained. Check for manually edited entries, then restart your client.',
)
