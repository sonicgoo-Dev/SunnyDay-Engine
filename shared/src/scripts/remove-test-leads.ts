// npm run remove-test-leads -- "Test Buyer" "Test Seller"          counts only, changes nothing
// npm run remove-test-leads -- --yes --workspace 1 "Test Buyer"   removes them, in that one workspace
//
// npm run remove-test-leads -- --email "Test Stranger"             the same, for a test lead made by a test email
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
// A test lead made by a test email, not by a website form.
const door = args.includes('--email') ? ('email' as const) : ('form' as const)
const at = args.indexOf('--workspace')
const only = at >= 0 ? Number(args[at + 1]) : null
const names = args.filter((a, i) => a !== '--yes' && a !== '--email' && i !== at && (at < 0 || i !== at + 1))
if (names.length === 0 || (only !== null && !(Number.isInteger(only) && only >= 1))) {
  console.error('Give the test names: npm run remove-test-leads -- "Test Buyer" "Test Seller"')
  process.exit(1)
}
if (really && only === null) {
  // One tester's "Test Buyer" must never be taken away with another's.
  console.error('To remove, say which workspace, by the number the count gave: npm run remove-test-leads -- --yes --workspace 1 "Test Buyer"')
  process.exit(1)
}
const { db, close } = openDb(readDatabaseUrl(), 1)
try {
  const all = await db.select({ id: workspace.id, createdAt: workspace.createdAt }).from(workspace).orderBy(asc(workspace.createdAt))
  let n = 0
  let people = 0
  const seen = new Set<string>()
  for (const w of all) {
    n++
    if (only !== null && n !== only) continue
    const r = await removeTestLeads(db, w.id, names, really, door)
    people += r.people
    names.filter((x) => !r.notFound.includes(x.replace(/\s+/g, ' ').trim())).forEach((x) => seen.add(x))
    if (r.people) console.log(`Workspace ${n} (made ${w.createdAt.toISOString().slice(0, 10)}): ${r.people} test ${r.people === 1 ? 'lead' : 'leads'} and ${r.submissions} website ${r.submissions === 1 ? 'form' : 'forms'} ${r.removed ? 'removed' : 'found'}${door === 'email' ? ' (made by email)' : ''}.`)
  }
  if (only !== null && only > all.length) console.log(`There is no workspace ${only}.`)
  const missing = names.filter((x) => !seen.has(x))
  if (missing.length) console.log(`Not found as ${door === 'email' ? 'an email' : 'a website'} lead that can be removed: ${missing.join(', ')}.`)
  console.log(people === 0 ? 'No test leads were found. Nothing was changed.' : really ? `Done: ${people} removed.` : `Nothing was changed. To remove these ${people}, run it again with --yes --workspace and the workspace's number before the names.`)
} catch (err) {
  console.error(err instanceof Error ? err.message : 'It did not work.')
  process.exitCode = 1
} finally {
  await close()
}
