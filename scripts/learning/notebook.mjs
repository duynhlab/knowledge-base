import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// Render from SQLite, the source of truth. Only manage files in our own generated directory.
export function persist(file, value) {
  const tmp = file + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, value, { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
const escape = (s) => s.replace(/([\\&<>*\[\]_`!~|])/g, '\\$1')
export function publishLocal(dir, groups) {
  const root = path.join(dir, 'generated-notes')
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  if (fs.lstatSync(root).isSymbolicLink())
    throw Error('Unexpected notebook link')
  const keep = new Set()
  function write(name, lines) {
    const file = path.join(root, name)
    keep.add(name)
    const content = lines.join('\n') + '\n'
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('Unexpected note link')
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content)
      persist(file, content)
  }
  const index = [
    '# Project memory',
    '',
    'Generated locally. Pending findings are hypotheses. Verify all evidence before reuse.',
    '',
  ]
  for (const { topic, items, action } of groups) {
    const file = 'note-' + topic + '.md'
    const text = ['# ' + topic, '', 'Review action · ' + action, '']
    for (const item of items) {
      text.push(
        '## ' + item.status + ' · ' + new Date(item.created).toISOString(),
        '',
        escape(item.finding),
        '',
        '- Source · ' + escape(item.target),
        '- Evidence · ' + escape(item.evidence),
        '- Next check · ' + escape(item.nextCheck),
        '- Record · ' + item.id,
        '',
      )
    }
    write(file, text)
    index.push(
      '- [' + topic + '](' + file + ') · ' + action + ' · ' + items.length,
    )
  }
  write('MEMORY.md', index)
  for (const file of fs.readdirSync(root)) {
    if (/^note-[a-z0-9-]+\.md$/.test(file) && !keep.has(file))
      fs.unlinkSync(path.join(root, file))
  }
}
export function matching(groups, prompt) {
  const words = new Set(
    String(prompt || '')
      .toLowerCase()
      .match(/[\p{L}0-9]{3,}/gu) || [],
  )
  // Do not inject model text into a client instruction. Only provide matching slugs and status.
  return groups
    .flatMap((g) => g.items)
    .filter((r) => ['approved', 'pending'].includes(r.status))
    .map((r) => {
      const keys = new Set(
        (r.topic + ' ' + r.target).toLowerCase().match(/[\p{L}0-9]{3,}/gu) ||
          [],
      )
      const terms = new Set(
        r.finding.toLowerCase().match(/[\p{L}0-9]{4,}/gu) || [],
      )
      let score = 0
      for (const w of words) score += keys.has(w) ? 3 : terms.has(w) ? 1 : 0
      return { topic: r.topic, status: r.status, score }
    })
    .filter((r) => r.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((r) => r.topic + ' (' + r.status + ')')
}
