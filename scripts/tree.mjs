// Index the docs of a checkout as they are on disk, so the MCP server can
// answer from the branch being worked on. The result lives in the user's
// data folder, never in this repository: the site is built from this
// repository's own docs only.
import { revision } from './revision.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const kb = fileURLToPath(new URL('..', import.meta.url))
const home =
  process.env.DUYNHLAB_KB_HOME ||
  path.join(os.homedir(), '.local/share/duynhlab-kb')

// Returns { dir } with a .generated folder, or { error } with the reason.
export function workingTree(docs) {
  const root = path.resolve(docs)
  if (!fs.existsSync(root)) return { error: 'no folder at ' + root }
  // A project can deliberately keep a signpost under docs/ after migration.
  if (fs.existsSync(path.join(root, '.kb-use-snapshot')))
    return { signpost: true }
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      return ''
    }
  }
  const dir = path.join(
    home,
    'trees',
    createHash('sha256').update(root).digest('hex').slice(0, 12),
  )
  fs.mkdirSync(dir + '/knowledge', { recursive: true })
  fs.rmSync(dir + '/docs', { recursive: true, force: true })
  fs.symlinkSync(root, dir + '/docs', 'dir')
  for (const name of fs.readdirSync(kb + 'knowledge'))
    if (name.endsWith('.json'))
      fs.copyFileSync(kb + 'knowledge/' + name, dir + '/knowledge/' + name)
  // Redirects keep the site's old links alive; they say nothing of a branch.
  fs.writeFileSync(
    dir + '/knowledge/redirects.json',
    '{"pages":{},"anchors":{}}',
  )
  fs.writeFileSync(
    dir + '/knowledge/source.json',
    JSON.stringify({
      ...revision(root, '.'),
      fingerprint: '',
      tree: 'working tree',
    }),
  )
  const run = spawnSync(process.execPath, [kb + 'scripts/index.mjs'], {
    cwd: dir,
    encoding: 'utf8',
  })
  if (run.status === 0) return { dir }
  const reason =
    run.stderr.match(/^\w*Error: (.+)$/m)?.[1] || 'the index failed'
  return { error: reason.replaceAll(os.homedir(), '~').slice(0, 200) }
}
