import { openStore } from './learning/store.mjs'
const [root, action = 'dream', id, prior] = process.argv.slice(2)
const store = openStore(root)
try {
  if (action === 'path') console.log(store.file)
  else if (action === 'history')
    console.log(JSON.stringify(store.history(), null, 2))
  else if (action === 'dream')
    console.log(
      JSON.stringify(
        store.report().filter((g) => g.action !== 'keep'),
        null,
        2,
      ),
    )
  else if (action === 'list')
    console.log(JSON.stringify(store.report(), null, 2))
  else if (['approve', 'reject'].includes(action))
    console.log(store.decide(id, action, prior))
  else
    throw Error(
      'Use dream | history | list | path | approve ID [previousID] | reject ID',
    )
} finally {
  store.close()
}
