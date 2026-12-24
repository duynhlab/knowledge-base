// Replace docs/ with the docs of a homelab checkout as they are on disk and
// record where they came from: the commit, and a fingerprint of the bytes.
// A checkout with uncommitted docs is recorded as such, so its content is
// never passed off as that commit. Usage: npm run sync -- ../homelab
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const source = process.argv[2] && path.resolve(process.argv[2])
if (!source || !fs.existsSync(path.join(source, 'docs')))
  throw Error('Usage: npm run sync -- <path to a homelab checkout>')
const git = (...args) =>
  execFileSync('git', ['-C', source, ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
const dirty = git('status', '--porcelain', '--', 'docs').trim()
// Tracked files and new ones not ignored; a file deleted on disk is gone.
const files = git(
  'ls-files',
  '-z',
  '--cached',
  '--others',
  '--exclude-standard',
  '--',
  'docs',
)
  .split('\0')
  .filter((file) => file && fs.existsSync(path.join(source, file)))
  .sort()
const hash = createHash('sha256')
fs.rmSync('docs', { recursive: true, force: true })
for (const file of files) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.copyFileSync(path.join(source, file), file)
  hash.update(file + '\0').update(fs.readFileSync(file))
}
const record = {
  repository: 'https://github.com/duynhlab/homelab',
  ref: git('rev-parse', 'HEAD').trim(),
  branch: git('rev-parse', '--abbrev-ref', 'HEAD').trim(),
  uncommitted: Boolean(dirty),
  // False until the commit is on a remote: links to it on GitHub are dead.
  published: Boolean(git('branch', '-r', '--contains', 'HEAD').trim()),
  fingerprint: hash.digest('hex').slice(0, 16),
}
fs.writeFileSync(
  'knowledge/source.json',
  JSON.stringify(record, null, 2) + '\n',
)
console.log({ files: files.length, ...record })
