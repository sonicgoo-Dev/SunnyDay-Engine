// npm run remove-test-leads -- "Test Buyer" "Test Seller"          counts only, changes nothing
// npm run remove-test-leads -- --yes "Test Buyer" "Test Seller"    removes them
//
// A one-time clean-up after trying the website add-on on a real site.
// Only people named exactly so, whose name starts with "Test ", and who
// came in as a lead from a website form. Prints numbers and the test
// names it was given, nothing else.
import { asc } from 'drizzle-orm'
import { openDb } from '../db/client.js'
import { workspace } from '../db/schema/index.js'
import { readDatabaseUrl } from '../env.js'
import { removeTestLeads } from './test-leads.js'

const args = process.argv.slice(2)
const really = args.includes('--yes')
const names = args.filter((a) => a !== '--yes')
if (names.length === 0) {
  console.error('Give the test names: npm run remove-test-leads -- "Test Buyer" "Test Seller"')
  process.exit(1)
}
const { db, close } = openDb(readDatabaseUrl(), 1)
try {
  const all = await db.select({ id: workspace.id, createdAt: workspace.createdAt }).from(workspace).orderBy(asc(workspace.createdAt))
  let n = 0
  let people = 0
  const seen = new Set<string>()
  for (const w of all) {
    const r = await removeTestLeads(db, w.id, names, really)
    n++
    people += r.people
    names.filter((x) => !r.notFound.includes(x.replace(/\s+/g, ' ').trim())).forEach((x) => seen.add(x))
    if (r.people) console.log(`Workspace ${n} (made ${w.createdAt.toISOString().slice(0, 10)}): ${r.people} test ${r.people === 1 ? 'lead' : 'leads'} and ${r.submissions} website ${r.submissions === 1 ? 'form' : 'forms'} ${r.removed ? 'removed' : 'found'}.`)
  }
  const missing = names.filter((x) => !seen.has(x))
  if (missing.length) console.log(`Not found anywhere as a website lead: ${missing.join(', ')}.`)
  console.log(people === 0 ? 'No test leads were found. Nothing was changed.' : really ? `Done: ${people} removed.` : `Nothing was changed. To remove these ${people}, run it again with --yes before the names.`)
} catch (err) {
  console.error(err instanceof Error ? err.message : 'It did not work.')
  process.exitCode = 1
} finally {
  await close()
}
