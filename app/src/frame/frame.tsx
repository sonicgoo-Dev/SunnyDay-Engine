// The frame every screen sits in: a menu down the left on a computer or
// tablet, and on a phone a slim bar with a Menu button that opens the same
// list. One list of screens at every width.
import { IconMenu2, IconPencil, IconPlus, IconX } from '@tabler/icons-react'
import { Link, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Guide } from '@/guide/guide-panel'
import { NotePanel } from '@/notes/note-panel'
import { learnZoneFn } from '@/today/today.functions'
import { authClient } from '@/lib/auth-client'
import { cn } from '@/lib/utils'
import { SCREENS } from './screens'
import { ThemeSwitch } from './theme-switch'
import { Wordmark } from './wordmark'

export type Who = { name: string; workspaceName: string; support?: boolean }

export function Frame({ me, children }: { me: Who; children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const { pathname } = useLocation()
  const openNote = () => {
    setMenuOpen(false)
    setNoteOpen(true)
  }

  // Her own time zone, for the morning email and every date she reads: her device says it once.
  // The server keeps it only for the agent, and only if none is kept yet; Settings changes it after that.
  useEffect(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (timeZone) void learnZoneFn({ data: { timeZone } }).catch(() => {})
  }, [])

  // Going to another screen closes the phone menu.
  useEffect(() => setMenuOpen(false), [pathname])

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-64 shrink-0 flex-col border-r bg-card md:flex">
        <Menu me={me} pathname={pathname} onNote={openNote} />
      </aside>

      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b bg-card px-4 md:hidden">
        <Wordmark className="text-2xl" />
        {/* Three buttons in a slim bar: on a phone they are words alone, so they fit the narrowest screen. */}
        <div className="flex items-center gap-1.5">
          <NoteButton onClick={openNote} compact />
          <AddLink compact />
          <Button variant="outline" className="px-2.5" aria-expanded={menuOpen} aria-controls="phone-menu" onClick={() => setMenuOpen(true)}>
            Menu
          </Button>
        </div>
      </header>

      {menuOpen && (
        <div id="phone-menu" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-20 flex flex-col bg-card md:hidden">
          <div className="flex h-14 items-center justify-between border-b px-4">
            <Wordmark className="text-2xl" />
            <Button variant="outline" onClick={() => setMenuOpen(false)}>
              <IconX aria-hidden className="size-5" />
              Close
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <Menu me={me} pathname={pathname} phone onNote={openNote} />
          </div>
        </div>
      )}

      {/* Room at the foot, so the Help button never sits on top of a page's last line. */}
      <main className="min-w-0 flex-1 pb-20">{children}</main>

      {/* Help, on every screen: the SunnyDay Guide opens over whatever is showing. */}
      <Guide pathname={pathname} />

      {/* Note, on every screen: a note is typed or spoken over whatever is showing. */}
      {noteOpen && <NotePanel pathname={pathname} onClose={() => setNoteOpen(false)} />}
    </div>
  )
}

function Menu({ me, pathname, phone = false, onNote }: { me: Who; pathname: string; phone?: boolean; onNote: () => void }) {
  return (
    <>
      {!phone && (
        <div className="flex flex-col gap-1 px-5 pt-7 pb-4">
          <Wordmark className="text-3xl" />
          <span className="text-xs text-muted-foreground">{me.workspaceName}</span>
          <div className="mt-4 flex gap-2">
            <NoteButton onClick={onNote} className="flex-1" />
            <AddLink className="flex-1" />
          </div>
        </div>
      )}
      <nav aria-label="Screens" className="flex flex-1 flex-col gap-1 px-3 py-3">
        {SCREENS.map((s) => {
          const open = pathname === s.to
          return (
            <Link
              key={s.to}
              to={s.to}
              aria-current={open ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground',
                open && 'bg-secondary text-secondary-foreground hover:bg-secondary',
              )}
            >
              <s.icon aria-hidden className="size-5" />
              {s.name}
            </Link>
          )
        })}
      </nav>
      <div className="flex flex-col gap-3 border-t px-4 py-4 text-xs text-muted-foreground">
        <ThemeSwitch />
        {me.support && (
          <Link to="/support" className="self-start font-semibold text-primary underline underline-offset-2">
            Questions sent to support
          </Link>
        )}
        <SignOut name={me.name} />
      </div>
    </>
  )
}

/** The Add button on every screen. It adds a person; deals join it in a later build. */
function AddLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link
      to="/contacts/new"
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        compact ? 'px-2.5' : 'px-4',
        className,
      )}
    >
      {!compact && <IconPlus aria-hidden className="size-5" />}
      Add
    </Link>
  )
}

/** The Note button on every screen, beside Add (Build 6). It opens the panel where a note is typed or spoken. */
function NoteButton({ onClick, className, compact = false }: { onClick: () => void; className?: string; compact?: boolean }) {
  return (
    <Button variant="outline" aria-haspopup="dialog" className={cn(compact && 'px-2.5', className)} onClick={onClick}>
      {!compact && <IconPencil aria-hidden className="size-5" />}
      Note
    </Button>
  )
}

function SignOut({ name }: { name: string }) {
  const router = useRouter()
  const [leaving, setLeaving] = useState(false)
  async function signOut() {
    setLeaving(true)
    await authClient.signOut()
    await router.navigate({ to: '/sign-in' })
  }
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {name}
      <Button variant="link" className="text-xs" disabled={leaving} onClick={signOut}>
        Sign out
      </Button>
    </span>
  )
}
