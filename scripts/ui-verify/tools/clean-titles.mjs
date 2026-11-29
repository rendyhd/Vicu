// Deletes the test server's tasks whose title starts with a prefix, for scenarios whose run failed
// before their own clean-up. `node scripts/ui-verify/tools/clean-titles.mjs "SDO "`
import { createApi, readApiToken } from '../lib.mjs'

const prefix = process.argv[2]
if (!prefix) {
  console.error('usage: clean-titles.mjs <title prefix>')
  process.exit(2)
}
const api = createApi(readApiToken())
const tasks = await api.list('/tasks', { s: prefix.trim() })
let deleted = 0
for (const task of tasks) {
  if (typeof task.title === 'string' && task.title.startsWith(prefix)) {
    await api.call('DELETE', `/tasks/${task.id}`)
    deleted++
  }
}
console.log(`deleted ${deleted} task(s) starting with "${prefix}"`)
