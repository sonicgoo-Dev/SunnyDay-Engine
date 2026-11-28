// The SunnyDay add-on on an agent's WordPress site posts each Fluent Forms
// submission here. No sign-in: the submission proves itself with the
// site's private key (see leads/door.server.ts).
import { createFileRoute } from '@tanstack/react-router'
import { receiveForm } from '@/leads/door.server'

export const Route = createFileRoute('/api/forms/fluent')({
  server: { handlers: { POST: ({ request }) => receiveForm(request) } },
})
