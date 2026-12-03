import { createFileRoute } from '@tanstack/react-router'
import { titleFor } from '@/frame/coming-soon'
import { TodayScreen } from '@/today/today-screen'
import { getToday } from '@/today/today.functions'

export const Route = createFileRoute('/_in/_frame/')({
  head: () => titleFor('/'),
  loader: () => getToday(),
  component: Today,
})

function Today() {
  return <TodayScreen view={Route.useLoaderData()} />
}
