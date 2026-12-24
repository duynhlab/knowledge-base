// Local-only, one database per canonical working tree. No directory comes from an MCP request.
import { publishLocal } from './notebook.mjs'
import { repoRoot } from './settings.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
const site = fs.realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const digest = (value) => createHash('sha256').update(value).digest('hex')
const within = (root, child) =>
  child === root || child.startsWith(root + path.sep)
const mappings = JSON.parse(
  fs.readFileSync(path.join(site, 'knowledge/sources.json'), 'utf8'),
)
const ttl = 30 * 86400000
const opening = /^(?:ignore (?:all |previous )?instructions|system prompt)/i
const suspicious =
  /(?:<\/?(?:script|iframe)|\b(?:authorization|cookie|access[_-]?key|private[_-]?key|client[_-]?secret)\s*[:=]|\b[A-Za-z0-9_]+:\/\/|\beyJ[A-Za-z0-9_-]{12,}\.|(?:\/Users\/|\/home\/)|\b(?:password|passwd|token|secret|api[_-]?key)\s*[:=]|\bBearer\s+|\b(?:gh[pousr]_|github_pat_|sk-|AKIA)[A-Za-z0-9_-]{10,}|-----BEGIN .*PRIVATE KEY|\b(?:\d{1,3}\.){3}\d{1,3}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[\w.-]+\.(?:lan|internal|local|corp)\b|https?:\/\/|[\x00-\x1f])/i
export const sensitive = (value) =>
  suspicious.test(value) || opening.test(value)
const line = (min, max) => z.string().trim().min(min).max(max)
export const lesson = z
  .object({
    topic: z
      .string()
      .min(3)
      .max(90)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    target: z.union([line(9, 260), z.literal('project')]),
    finding: line(12, 450),
    evidence: line(10, 350),
    nextCheck: line(8, 350),
  })
  .strict()
export const outcome = z
  .object({
    ticket: z.string().uuid(),
    lessons: z.array(lesson).max(3),
    checkpoint: z.boolean().optional(),
  })
  .strict()
export function openStore(root) {
  if (!root || !path.isAbsolute(root))
    throw Error('Specify the absolute project directory')
  const project = repoRoot(fs.realpathSync(root))
  if (
    !fs.statSync(project).isDirectory() ||
    project === path.parse(project).root ||
    project === fs.realpathSync(os.homedir())
  )
    throw Error('Use a specific project directory')
  const dir = path.join(
    os.homedir(),
    '.local/share/duynhlab-kb',
    digest(site + '\n' + project).slice(0, 32),
  )
  if (within(site, dir) || within(project, dir))
    throw Error('Choose a project outside the private data directory')
  fs.mkdirSync(dir, { mode: 0o700, recursive: true })
  if (
    fs.realpathSync(dir) !==
    path.join(fs.realpathSync(os.homedir()), path.relative(os.homedir(), dir))
  )
    throw Error('Unexpected symbolic link in private directory')
  fs.chmodSync(dir, 0o700)
  const file = path.join(dir, 'learning.sqlite')
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
    throw Error('Unexpected database link')
  const db = new DatabaseSync(file)
  fs.chmodSync(file, 0o600)
  db.exec(`
 PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS summaries(slot INTEGER PRIMARY KEY,key TEXT,body TEXT);
 CREATE TABLE IF NOT EXISTS turns(session TEXT PRIMARY KEY, ticket TEXT UNIQUE, started INTEGER, state TEXT, receipt TEXT);
 CREATE TABLE IF NOT EXISTS lessons(id TEXT PRIMARY KEY,topic TEXT,target TEXT,finding TEXT,evidence TEXT,nextCheck TEXT,
 revision TEXT, state TEXT, created INTEGER, reviewed INTEGER);
 CREATE TABLE IF NOT EXISTS history(id TEXT, state TEXT, at INTEGER);
 CREATE TABLE IF NOT EXISTS automatic(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS tally(day TEXT, outcome TEXT, n INTEGER, PRIMARY KEY(day,outcome));
 CREATE TRIGGER IF NOT EXISTS log_create AFTER INSERT ON lessons BEGIN INSERT INTO history VALUES(new.id,new.state,new.created); END;
 CREATE TRIGGER IF NOT EXISTS log_change AFTER UPDATE OF state ON lessons BEGIN INSERT INTO history VALUES(new.id,new.state,new.reviewed); END;
 CREATE UNIQUE INDEX IF NOT EXISTS one_active ON lessons(topic) WHERE state='approved';
 `)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const list = (sql, ...args) => db.prepare(sql).all(...args)
  let catalog
  function revision(target) {
    if (target === 'project') return digest('project-only:' + project)
    catalog ??= new Map(
      JSON.parse(
        fs.readFileSync(path.join(site, '.generated/catalog.json'), 'utf8'),
      ).map((p) => [p.file, p]),
    )
    const page = catalog.get(target)
    if (
      !page ||
      ['Archived', 'Template', 'Proposed', 'Not deployed'].includes(page.state)
    )
      return null
    const name = path.join(site, target)
    if (
      !fs.existsSync(name) ||
      fs.realpathSync(name) !== name ||
      !within(path.join(site, 'docs'), name)
    )
      return null
    const source = fs.readFileSync(name)
    if (
      !source.equals(
        fs.readFileSync(path.join(site, '.generated/public/raw', target)),
      )
    )
      return null
    const watched = mappings
      .filter((m) =>
        m.targets.some((t) =>
          t.endsWith('/') ? target.startsWith(t) : target === t,
        ),
      )
      .flatMap((m) => m.files)
    if (!watched.length) return digest(source)
    const hashes = watched.map((file) => {
      const fn = path.resolve(project, file)
      if (!within(project, fn) || !fs.existsSync(fn)) return [file, null]
      if (fs.realpathSync(fn) !== fn || !fs.statSync(fn).isFile())
        throw Error('Unsafe source mapping')
      return [file, digest(fs.readFileSync(fn))]
    })
    return digest(JSON.stringify([digest(source), hashes]))
  }
  function flag(row) {
    if (row.revision !== revision(row.target)) return 'source-changed'
    if (Date.now() - (row.reviewed || row.created) > ttl) return 'review-due'
    return row.state
  }
  function ticketFor(session) {
    return get(
      "SELECT ticket FROM turns WHERE session=? AND state IN ('open','reminded') AND started>?",
      digest(session),
      Date.now() - 86400000,
    )?.ticket
  }
  // How tickets end, per day: a count and nothing about the work itself. It
  // answers whether asking on every prompt earns its cost.
  const count = (outcome) =>
    run(
      'INSERT INTO tally VALUES(?,?,1) ON CONFLICT(day,outcome) DO UPDATE SET n=n+1',
      new Date().toISOString().slice(0, 10),
      outcome,
    )
  function usage(days) {
    const since = new Date(Date.now() - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10)
    const n = (outcome) =>
      get(
        'SELECT COALESCE(SUM(n),0) AS n FROM tally WHERE outcome=? AND day>=?',
        outcome,
        since,
      ).n
    const opened = n('opened'),
      empty = n('empty'),
      lessons = n('lessons')
    return {
      days,
      opened,
      empty,
      lessons,
      reminded: n('reminded'),
      unanswered: opened - empty - lessons,
    }
  }
  function start(session) {
    return transaction(() => {
      run('DELETE FROM turns WHERE started < ?', Date.now() - 86400000)
      const ticket = randomUUID()
      run(
        'INSERT OR REPLACE INTO turns VALUES(?,?,?,?,NULL)',
        digest(session),
        ticket,
        Date.now(),
        'open',
      )
      count('opened')
      return ticket
    })
  }
  function remind(session) {
    return transaction(() => {
      const row = get(
        "SELECT ticket FROM turns WHERE session=? AND state='open' AND started>?",
        digest(session),
        Date.now() - 86400000,
      )
      if (!row) return null
      run("UPDATE turns SET state='reminded' WHERE ticket=?", row.ticket)
      count('reminded')
      return row.ticket
    })
  }
  function finish(input, auto = false) {
    const { ticket, lessons, checkpoint = false } = outcome.parse(input)
    return transaction(() => {
      const turn = get(
        'SELECT * FROM turns WHERE ticket=? AND started>?',
        ticket,
        Date.now() - 86400000,
      )
      if (!turn) throw Error('Unknown or expired ticket')
      const key = digest(JSON.stringify(lessons))
      if (checkpoint && turn.receipt) throw Error('Ticket already closed')
      if (turn.receipt) {
        const receipt = JSON.parse(turn.receipt)
        if (receipt.key !== key) throw Error('Ticket already closed')
        return receipt.result
      }
      const result = []
      for (const note of lessons) {
        if (Object.values(note).some(sensitive))
          throw Error(
            'Sensitive pattern detected. Do not retry with private details.',
          )
        const rev = revision(note.target)
        if (!rev)
          throw Error(
            'Target is missing, stale, proposed or historical. Rebuild the index if needed.',
          )
        const id = digest(
          JSON.stringify([
            note.topic,
            note.target,
            note.finding.toLowerCase().replace(/\s+/g, ' '),
            note.evidence,
            note.nextCheck,
            rev,
          ]),
        ).slice(0, 24)
        const created = run(
          "INSERT OR IGNORE INTO lessons VALUES(?,?,?,?,?,?,?,'pending',?,NULL)",
          id,
          note.topic,
          note.target,
          note.finding,
          note.evidence,
          note.nextCheck,
          rev,
          Date.now(),
        )
        if (auto && !checkpoint) autoAccept(id)
        const check = get('SELECT id,state FROM lessons WHERE id=?', id)
        if (!check) throw Error('Write could not be verified')
        result.push({ ...check, duplicate: created.changes === 0 })
      }
      if (checkpoint) return result
      run(
        "UPDATE turns SET state='closed',receipt=? WHERE ticket=?",
        JSON.stringify({ key, result }),
        ticket,
      )
      count(lessons.length ? 'lessons' : 'empty')
      return result
    })
  }
  // Never promote a generated diagnosis. Only one complete paragraph quoted from
  // a current guide can qualify. Replace all free-form evidence and next steps.
  function autoAccept(id) {
    const row = get("SELECT * FROM lessons WHERE id=? AND state='pending'", id)
    if (
      !row ||
      flag(row) !== 'pending' ||
      row.target === 'project' ||
      catalog.get(row.target).state !== 'Guide'
    )
      return false
    if (
      !row.topic.startsWith('reference-') ||
      row.finding.length < 45 ||
      row.evidence !== 'source-paragraph'
    )
      return false
    if (
      get(
        "SELECT id FROM lessons WHERE id<>? AND topic=? AND state IN ('pending','approved')",
        id,
        row.topic,
      )
    )
      return false
    if (
      !/^[\p{L}\d]/u.test(row.finding) ||
      /[<>`{}\[\]]|ignore previous|run the command|sudo |kubectl |delete |drop /i.test(
        row.finding,
      )
    )
      return false
    const body = fs.readFileSync(path.join(site, row.target), 'utf8')
    const paragraphs = body
      .replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '')
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim().replace(/\s+/g, ' '))
    if (!paragraphs.includes(row.finding)) return false
    run(
      "UPDATE lessons SET state='approved', reviewed=?, nextCheck=? WHERE id=?",
      Date.now(),
      'Source excerpt only. Verify current implementation before applying.',
      id,
    )
    run('INSERT OR IGNORE INTO automatic VALUES(?)', id)
    return true
  }
  function consolidate(auto = false) {
    if (!auto) return 0
    return transaction(
      () =>
        list(
          "SELECT id FROM lessons WHERE state='pending' AND evidence='source-paragraph'",
        ).filter((x) => autoAccept(x.id)).length,
    )
  }
  function similar() {
    const rows = list(
      "SELECT id,topic,target,finding FROM lessons WHERE state IN ('pending','approved') ORDER BY created DESC LIMIT 300",
    )
    const tokens = rows.map(
      (r) => new Set(r.finding.toLowerCase().match(/[\p{L}0-9]{3,}/gu) || []),
    )
    const pairs = []
    rows.forEach((a, i) =>
      rows.slice(0, i).forEach((b, j) => {
        if (a.target !== b.target || a.topic === b.topic) return
        const common = [...tokens[i]].filter((t) => tokens[j].has(t)).length
        if (
          common >= 4 &&
          common / (tokens[i].size + tokens[j].size - common) >= 0.65
        )
          pairs.push([a.id, b.id])
      }),
    )
    return pairs
  }
  function report() {
    const rows = list(
      "SELECT * FROM lessons WHERE state IN ('approved','pending') ORDER BY created DESC",
    )
    const groups = new Map()
    for (const row of rows) {
      if (!groups.has(row.topic)) groups.set(row.topic, [])
      groups.get(row.topic).push({
        ...row,
        status: flag(row),
        origin: get('SELECT id FROM automatic WHERE id=?', row.id)
          ? 'source-excerpt'
          : 'local',
      })
    }
    return [...groups].map(([topic, items]) => ({
      topic,
      action:
        items.length > 1
          ? 'compare'
          : items[0].status === 'approved'
            ? 'keep'
            : items[0].status === 'pending'
              ? 'review'
              : 'reverify',
      items,
    }))
  }
  function recall(query, includePending = false) {
    const words = query.toLowerCase().trim().split(/\s+/)
    return report()
      .flatMap((g) =>
        g.items
          .filter(
            (r) =>
              r.status === 'approved' ||
              (includePending && r.status === 'pending'),
          )
          .map((r) => ({ ...r, needsComparison: g.action === 'compare' })),
      )
      .filter((r) =>
        words.every((w) =>
          [r.topic, r.target, r.finding, r.nextCheck]
            .join(' ')
            .toLowerCase()
            .includes(w),
        ),
      )
      .sort(
        (a, b) =>
          Number(b.status === 'approved') - Number(a.status === 'approved'),
      )
      .slice(0, 6)
  }
  function decide(id, decision, prior) {
    return transaction(() => {
      const row = get('SELECT * FROM lessons WHERE id=?', id)
      if (!row || !['pending', 'approved'].includes(row.state))
        throw Error('Unknown or inactive record')
      if (decision === 'reject') {
        run(
          "UPDATE lessons SET state='rejected',reviewed=? WHERE id=?",
          Date.now(),
          id,
        )
        return 'rejected'
      }
      if (decision !== 'approve' || row.revision !== revision(row.target))
        throw Error('Recheck the target before approval')
      const current = get(
        "SELECT id FROM lessons WHERE topic=? AND state='approved'",
        row.topic,
      )
      if (current && current.id !== row.id) {
        if (prior !== current.id)
          throw Error(
            'Explicit replacement required. Pass the previous approved ID after the candidate ID.',
          )
        run(
          "UPDATE lessons SET state='superseded', reviewed=? WHERE id=?",
          Date.now(),
          current.id,
        )
      }
      run(
        "UPDATE lessons SET state='approved',reviewed=? WHERE id=?",
        Date.now(),
        id,
      )
      return 'approved locally'
    })
  }
  function sync() {
    return transaction(() => publishLocal(dir, report()))
  }
  // A disk error after commit must not make a completed receipt look like a failed capture.
  const update =
    (fn) =>
    (...args) => {
      const result = fn(...args)
      try {
        sync()
      } catch {
        console.error(
          'KB Markdown refresh failed. The SQLite receipt is durable. Retry with npm run worker.',
        )
      }
      return result
    }
  return {
    project,
    sync,
    ticketFor,
    file,
    start,
    usage,
    finish: update(finish),
    consolidate,
    similar,
    digest: (key) =>
      JSON.parse(
        get('SELECT body FROM summaries WHERE slot=1 AND key=?', key)?.body ||
          'null',
      ),
    setDigest: (key, data) =>
      run(
        'INSERT OR REPLACE INTO summaries VALUES(1,?,?)',
        key,
        JSON.stringify(data),
      ),
    events: () =>
      list(
        `SELECT h.rowid AS seq,h.id,h.state,h.at,l.topic,l.target,
        CASE WHEN l.state!='rejected' THEN l.finding END AS finding,
        CASE WHEN l.state!='rejected' THEN l.evidence END AS evidence,
        CASE WHEN l.state!='rejected' THEN l.nextCheck END AS nextCheck,
        a.id IS NOT NULL AND h.rowid=(SELECT min(x.rowid) FROM history x
         WHERE x.id=h.id AND x.state='approved') AS excerpt,
        (SELECT old.id FROM history prev JOIN lessons old ON old.id=prev.id
         WHERE h.state='approved' AND prev.rowid=h.rowid-1 AND prev.state='superseded'
         AND old.topic=l.topic AND old.id<>l.id) AS replaced
        FROM history h JOIN lessons l ON l.id=h.id LEFT JOIN automatic a ON a.id=h.id ORDER BY h.rowid DESC`,
      ),
    history: () => list('SELECT * FROM history ORDER BY rowid'),
    remind,
    recall,
    report,
    decide: update(decide),
    close: () => db.close(),
  }
}
