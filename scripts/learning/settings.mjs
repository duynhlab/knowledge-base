import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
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
// A linked git worktree belongs to its main checkout. Both links must agree,
// so a directory cannot claim another repository by writing a .git file.
export function repoRoot(dir) {
  try {
    const dot = path.join(dir, '.git')
    if (!fs.lstatSync(dot).isFile()) return dir
    const text = fs.readFileSync(dot, 'utf8').trim()
    if (!text.startsWith('gitdir: ')) return dir
    const gitdir = fs.realpathSync(path.resolve(dir, text.slice(8)))
    const read = (name) =>
      fs.readFileSync(path.join(gitdir, name), 'utf8').trim()
    const common = fs.realpathSync(path.resolve(gitdir, read('commondir')))
    if (
      path.basename(common) !== '.git' ||
      path.dirname(gitdir) !== path.join(common, 'worktrees') ||
      fs.realpathSync(path.resolve(gitdir, read('gitdir'))) !==
        fs.realpathSync(dot)
    )
      return dir
    return path.dirname(common)
  } catch {
    return dir
  }
}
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
  // Claude Code keeps a personal server in its local scope, outside the
  // project. `node` comes from PATH, so a Node upgrade does not break it.
  const claude = (...extra) => [
    'mcp',
    'add',
    '--scope',
    'local',
    'duynhlab-kb',
    '--',
    'node',
    ...args,
    ...extra,
  ]
  return { hooks, mcp, toml, claude }
}
// Run the Claude Code CLI in a checkout. Local scope is keyed by that path.
export function claudeCli(cwd, args) {
  const run = spawnSync('claude', args, { cwd, encoding: 'utf8' })
  if (run.error?.code === 'ENOENT')
    throw Error(
      'The claude command is not on PATH. Install Claude Code, or run in ' +
        cwd +
        ': claude ' +
        args.join(' '),
    )
  return run
}
// A checkout whose shared settings enable the duynhlab plugin gets the server
// from it, in every worktree, so setup registers nothing there.
export const pluginServer = 'plugin:duynhlab:duynhlab-kb'
export function carried(checkout) {
  try {
    const shared = JSON.parse(
      fs.readFileSync(path.join(checkout, '.claude/settings.json'), 'utf8'),
    )
    return shared.enabledPlugins?.['duynhlab@duynhlab'] === true
  } catch {
    return false
  }
}
// The entry setup used to write into the project's shared .mcp.json.
export const legacyEntry = (entry) =>
  entry?.args?.[0] === path.join(site, 'scripts/mcp.mjs')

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
