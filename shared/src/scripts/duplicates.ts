// npm run duplicates — counts people who are in Contacts more than once,
// for each workspace. It prints numbers only (never a name or an address)
// and changes nothing.
import { asc } from 'drizzle-orm'
import { countDuplicates } from '../contacts/duplicates.js'
import { openDb } from '../db/client.js'
import { workspace } from '../db/schema/index.js'
import { readDatabaseUrl } from '../env.js'

const { db, close } = openDb(readDatabaseUrl(), 1)
try {
  const all = await db.select({ id: workspace.id, createdAt: workspace.createdAt }).from(workspace).orderBy(asc(workspace.createdAt))
  let n = 0
  for (const w of all) {
    const c = await countDuplicates(db, w.id)
    console.log(
      `Workspace ${++n} (made ${w.createdAt.toISOString().slice(0, 10)}): ${c.people} ${c.people === 1 ? 'person is' : 'people are'} in Contacts more than once ` +
        `(${c.extra} extra ${c.extra === 1 ? 'contact' : 'contacts'}). ${c.samePhoneOnly} more ${c.samePhoneOnly === 1 ? 'pair shares' : 'pairs share'} only a phone number. ` +
        `${c.waitingButKnown} waiting ${c.waitingButKnown === 1 ? 'card is' : 'cards are'} for someone already in Contacts. Contacts looked at: ${c.reachable}.`,
    )
  }
  console.log('Nothing was changed.')
} finally {
  await close()
}
