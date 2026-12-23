import { summarize, digestInput } from './fallback.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { profiles, projectKey } from './settings.mjs'
import { openStore } from './store.mjs'

export function localRequest(req) {
  const host = req.headers.host
  return (
    req.method === 'POST' &&
    /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) &&
    ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(
      req.socket.remoteAddress,
    ) &&
    req.headers.origin === 'http://' + host &&
    req.headers['sec-fetch-site'] === 'same-origin' &&
    req.headers['x-kb-local'] === '1'
  )
}
export function dashboard(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!localRequest(req)) {
    res.statusCode = 403
    res.end()
    return
  }
  res.setHeader('Content-Type', 'application/json')
  let db
  try {
    const available = profiles().filter(
      (entry) =>
        fs.existsSync(entry.project) &&
        fs.realpathSync(entry.project) === entry.project,
    )
    const key = req.headers['x-kb-project']
    const active = key
      ? available.find((entry) => projectKey(entry.project) === key)
      : available[0]
    if (!active && key) {
      res.statusCode = 404
      res.end('{}')
      return
    }
    if (!active) {
      res.end(JSON.stringify({ enabled: false }))
      return
    }
    db = openStore(active.project)
    const groups = db.report()
    res.end(
      JSON.stringify({
        enabled: true,
        projectId: projectKey(db.project),
        projects: available.map((entry) => ({
          id: projectKey(entry.project),
          name: path.basename(entry.project),
        })),
        project: path.basename(db.project),
        client: active.client,
        summary: active.model
          ? db.digest(digestInput(groups)?.key || '')
          : null,
        groups,
        history: db.events(),
      }),
    )
  } catch {
    res.statusCode = 503
    res.end('{}')
  } finally {
    db?.close()
  }
}
export async function refresh() {
  for (const active of profiles()) {
    if (
      !fs.existsSync(active.project) ||
      fs.realpathSync(active.project) !== active.project
    )
      continue
    let db
    try {
      db = openStore(active.project)
      db.consolidate(true)
      db.sync()
      if (active.model) await summarize(db, active.model)
    } catch {
      console.error(
        'KB refresh skipped for a project. Check setup and local model.',
      )
    } finally {
      db?.close()
    }
  }
}
