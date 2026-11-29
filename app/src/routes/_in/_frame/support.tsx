// The support page. Not one of the nine screens and not on anyone's menu
// but the support sign-in's. For everyone else the server says the page is
// not here, before anything is read.
import { createFileRoute } from '@tanstack/react-router'
import { getSupportQuestions } from '@/support/support.functions'
import { SupportScreen } from '@/support/support-screen'

export const Route = createFileRoute('/_in/_frame/support')({
  head: () => ({ meta: [{ title: 'Questions sent to support · SunnyDay' }] }),
  loader: () => getSupportQuestions(),
  component: Support,
})

function Support() {
  return <SupportScreen questions={Route.useLoaderData()} />
}
