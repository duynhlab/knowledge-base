// Replace docs/ with the docs tracked in a homelab checkout and record
// the commit they came from. Usage: npm run sync -- ../homelab
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const source = process.argv[2] && path.resolve(process.argv[2])
if (!source || !fs.existsSync(path.join(source, 'docs')))
  throw Error('Usage: npm run sync -- <path to a homelab checkout>')
const git = (...args) =>
  execFileSync('git', ['-C', source, ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
const dirty = git('status', '--porcelain', '--', 'docs').trim()
const files = git('ls-files', '-z', '--', 'docs').split('\0').filter(Boolean)
fs.rmSync('docs', { recursive: true, force: true })
for (const file of files) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.copyFileSync(path.join(source, file), file)
}
const record = {
  repository: 'https://github.com/duynhlab/homelab',
  ref: git('rev-parse', 'HEAD').trim(),
  branch: git('rev-parse', '--abbrev-ref', 'HEAD').trim(),
  uncommitted: Boolean(dirty),
}
fs.writeFileSync(
  'knowledge/source.json',
  JSON.stringify(record, null, 2) + '\n',
)
console.log({ files: files.length, ...record })
