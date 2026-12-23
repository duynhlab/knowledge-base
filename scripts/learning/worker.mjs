import { openStore } from './store.mjs'
const [project, ...flags] = process.argv.slice(2)
const db = openStore(project)
function tick() {
  try {
    const changed = db.consolidate(flags.includes('--auto'))
    db.sync()
    const queue = db.report().filter((g) => g.action !== 'keep')
    console.log(
      JSON.stringify({
        time: new Date().toISOString(),
        accepted: changed,
        review: queue.map((g) => ({ topic: g.topic, action: g.action })),
        similar: db.similar(),
      }),
    )
  } catch {
    console.error(
      'Index or local storage unavailable. Check the project and rebuild the catalog.',
    )
    if (!flags.includes('--watch')) process.exitCode = 1
  }
}
tick()
if (flags.includes('--watch')) {
  const timer = setInterval(tick, 300000)
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      clearInterval(timer)
      db.close()
    })
} else db.close()
