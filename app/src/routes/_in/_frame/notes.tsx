import { createFileRoute } from '@tanstack/react-router'
import { titleFor } from '@/frame/coming-soon'
import { NotesScreen } from '@/notes/notes-screen'
import { getNotes } from '@/notes/notes.functions'

export const Route = createFileRoute('/_in/_frame/notes')({
  head: () => titleFor('/notes'),
  loader: () => getNotes(),
  component: Notes,
})

function Notes() {
  const view = Route.useLoaderData()
  return <NotesScreen view={view} timeZone={view.timeZone} />
}
