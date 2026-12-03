import { createFileRoute } from '@tanstack/react-router'
import { AddScreen } from '@/contacts/add-screen'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_in/_frame/contacts_/new')({
  head: () => ({ meta: [{ title: 'Add someone · SunnyDay' }] }),
  // name and fact come from the Notes screen's "Add a new person" (Build 6): the name as her note says it, and the fact to file to them.
  validateSearch: (s: Record<string, unknown>): { business?: boolean; name?: string; fact?: string } => ({
    ...(s.business === true || s.business === 'true' ? { business: true } : {}),
    ...(typeof s.name === 'string' && s.name.trim() ? { name: s.name.trim().slice(0, 200) } : {}),
    ...(typeof s.fact === 'string' && UUID.test(s.fact) ? { fact: s.fact } : {}),
  }),
  component: Add,
})

function Add() {
  const { business, name, fact } = Route.useSearch()
  return <AddScreen startAsBusiness={business === true} {...(name ? { startName: name } : {})} {...(fact ? { forFact: fact } : {})} />
}
