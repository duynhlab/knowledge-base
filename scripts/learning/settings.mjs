import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
export const site = fs.realpathSync(
  fileURLToPath(new URL('../../', import.meta.url)),
)
export const home = path.join(os.homedir(), '.local/share/duynhlab-kb')
export const activeFile = path.join(
  home,
  'site-' +
    createHash('sha256').update(site).digest('hex').slice(0, 24) +
    '.json',
)
export function settings() {
  if (!fs.existsSync(activeFile)) return null
  if (fs.lstatSync(activeFile).isSymbolicLink())
    throw Error('Unexpected settings link')
  return JSON.parse(fs.readFileSync(activeFile, 'utf8'))
}
export function config(project, model) {
  const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
  const args = [
    path.join(site, 'scripts/mcp.mjs'),
    '--project',
    project,
    '--auto',
  ]
  const command = [
    process.execPath,
    path.join(site, 'scripts/learning/hook.mjs'),
    project,
    '--remind',
    ...(model ? ['--ollama', model] : []),
  ]
    .map(quote)
    .join(' ')
  const hooks = {
    hooks: [{ type: 'command', command, timeout: model ? 55 : 15 }],
  }
  const mcp = { command: process.execPath, args }
  const toml =
    '[mcp_servers.duynhlab-kb]\ncommand = ' +
    JSON.stringify(mcp.command) +
    '\nargs = ' +
    JSON.stringify(args) +
    '\n'
  return { hooks, mcp, toml }
}

// Older site settings contained only one project. Only registered paths may be opened.
export const profiles = (current = settings()) =>
  current?.projects ?? (current ? [current] : [])
export const projectKey = (root) =>
  createHash('sha256')
    .update(site + '\n' + root)
    .digest('hex')
    .slice(0, 24)
export const projectSettings = (projects) =>
  JSON.stringify({ ...projects[0], projects })
