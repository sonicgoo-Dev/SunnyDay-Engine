// Rule 1 at the door: every server function must run the session check,
// which is also what hands it its workspace. This reads every
// *.functions.ts file and fails if one makes a server function without it.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../src', import.meta.url))

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return filesUnder(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

/** The code with its comments taken out, so a commented-out check does not count. */
const code = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

// The only addresses that answer without a session: the host's health
// check, sign-in itself, and the website door. Adding one here is a
// decision, not a chore.
//
// Decided by Eric, Nov 28, 2026 (Build 5): the website door, where the
// SunnyDay add-on posts a form submission, needs no sign-in and proves
// itself with the site's private key. The test below holds it to that.
const OPEN_ADDRESSES = ['routes/healthz.ts', 'routes/api/auth/$.ts', 'routes/api/forms/fluent.ts']
// Addresses the browser itself must travel to (the trip to Google and
// back). Each checks the session in the function it hands the request to.
const SELF_CHECKING = { 'routes/api/mail/google/start.ts': 'mail/connect.server.ts', 'routes/api/mail/google/callback.ts': 'mail/connect.server.ts' }

describe('server functions', () => {
  const all = filesUnder(SRC)
  const makers = all.filter((f) => code(f).includes('createServerFn('))

  it('exist (so this test is looking at something)', () => {
    expect(makers.length).toBeGreaterThan(0)
  })

  it('are only made in *.functions.ts files', () => {
    expect(makers.filter((f) => !f.endsWith('.functions.ts'))).toEqual([])
  })

  it('every one runs the signed-in check', () => {
    for (const file of makers) {
      const made = code(file).split('createServerFn(').slice(1)
      for (const [i, rest] of made.entries()) {
        // The check must be attached before the handler is.
        const beforeHandler = rest.split('.handler(')[0] ?? ''
        expect(beforeHandler, `${file} (server function ${i + 1})`).toContain('.middleware([signedInOnly')
      }
    }
  })

  it('only the health check and sign-in answer without a session', () => {
    const own = all.filter((f) => /\bhandlers\s*:/.test(code(f))).map((f) => f.slice(SRC.length + 1).split('\\').join('/'))
    expect(own.sort()).toEqual([...OPEN_ADDRESSES, ...Object.keys(SELF_CHECKING)].sort())
  })

  it('the addresses that check the session themselves really do, before anything else', () => {
    for (const checker of new Set(Object.values(SELF_CHECKING))) {
      const text = code(join(SRC, checker))
      for (const fn of text.split(/export async function /).slice(1)) {
        const name = fn.slice(0, fn.indexOf('('))
        const body = fn.slice(fn.indexOf('{'))
        const firstStatement = body.split('\n').map((l) => l.trim()).filter(Boolean)[1] ?? ''
        if (/Request\b/.test(fn.slice(0, fn.indexOf('{')))) expect(firstStatement, `${checker}: ${name}`).toMatch(/const me = await signedIn\(request\.headers\)/)
      }
    }
  })

  it('the website door does one thing: hands the request to the check of the site\'s key, and logs nothing', () => {
    const route = code(join(SRC, 'routes/api/forms/fluent.ts'))
    expect(route).toMatch(/handlers: \{ POST: \(\{ request \}\) => receiveForm\(request\) \}/)
    expect(route).not.toMatch(/GET|PUT|DELETE/)
    const door = code(join(SRC, 'leads/door.server.ts'))
    // Everything it stores goes through acceptSubmission, which refuses whatever the key did not sign.
    expect(door.match(/acceptSubmission\(/g)).toHaveLength(1)
    expect(door).not.toMatch(/console\.|getDb\(\)\.(insert|update|delete|select|execute)|inWorkspace|signedIn/)
    // What cannot be proven is turned away before the message is read or the database is asked.
    expect(door.indexOf('couldBeProven(top)')).toBeLessThan(door.indexOf('bodyOf(request)'))
    expect(door.indexOf('bodyOf(request)')).toBeLessThan(door.indexOf('acceptSubmission('))
  })

  it('the add-on key reaches a screen from one place only, and only straight after it is made', () => {
    const makers = all.filter((f) => /makeSiteKey\(/.test(code(f))).map((f) => f.slice(SRC.length + 1))
    expect(makers).toEqual(['settings/settings.server.ts'])
    const server = code(join(SRC, 'settings/settings.server.ts'))
    expect(server.match(/makeSiteKey\(/g)).toHaveLength(1)
    // What Settings reads on every visit has no key in it.
    expect(server.split('export async function makeWebsiteKey')[0]).not.toMatch(/\bkey:/)
    for (const f of all) expect(code(f), f).not.toMatch(/console\.(log|info|warn|error)\([^)]*\bkey\b/)
  })

  it('no page or component opens the database itself', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.tsx$/.test(name) && /db\.server|@sunnyday\/shared/.test(readFileSync(path, 'utf8'))) offenders.push(path)
      }
    }
    walk(SRC)
    expect(offenders).toEqual([])
  })
})
