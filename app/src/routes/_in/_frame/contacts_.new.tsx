import { createFileRoute } from '@tanstack/react-router'
import { AddScreen } from '@/contacts/add-screen'
import { factNameFn } from '@/notes/notes.functions'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_in/_frame/contacts_/new')({
  head: () => ({ meta: [{ title: 'Add someone · SunnyDay' }] }),
  // fact comes from the Notes screen's "Add a new person" (Build 6): the fact to file to them once they are added.
  // Only its id travels in the address. The name her note gives is read on the server, so her words never sit in a web address.
  validateSearch: (s: Record<string, unknown>): { business?: boolean; fact?: string } => ({
    ...(s.business === true || s.business === 'true' ? { business: true } : {}),
    ...(typeof s.fact === 'string' && UUID.test(s.fact) ? { fact: s.fact } : {}),
  }),
  loaderDeps: ({ search }) => ({ fact: search.fact }),
  loader: async ({ deps }) => ({ name: deps.fact ? await factNameFn({ data: { factId: deps.fact } }) : null }),
  component: Add,
})

function Add() {
  const { business, fact } = Route.useSearch()
  const { name } = Route.useLoaderData()
  return <AddScreen startAsBusiness={business === true} {...(name ? { startName: name } : {})} {...(fact ? { forFact: fact } : {})} />
}
